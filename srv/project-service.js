const cds = require('@sap/cds');

/** @cap-js/sqlite and @cap-js/hana return LargeBinary columns as a Readable
 * stream (not a Buffer) when explicitly selected - drain it into a Buffer. */
async function streamToBuffer(streamOrBuffer) {
  if (!streamOrBuffer) return null;
  if (Buffer.isBuffer(streamOrBuffer)) return streamOrBuffer;
  const chunks = [];
  for await (const chunk of streamOrBuffer) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

module.exports = cds.service.impl(async function (srv) {
  const { Tasks, Attachments } = srv.entities;

  // The service-exposed "Attachments" projection deliberately excludes the
  // LargeBinary "content" column (so list reads stay lightweight). For the
  // custom upload/download logic below we need the FULL underlying DB entity,
  // content column included - otherwise SELECT/INSERT against the service
  // entity would silently drop "content" and downloads would come back empty.
  const { Attachments: AttachmentsDb } = cds.entities('projectmgmt');

  // ---------------------------------------------------------------------
  // READ enrichment: computed columns not persisted in the DB
  // ---------------------------------------------------------------------
  srv.after('READ', Tasks, (rows) => {
    const list = Array.isArray(rows) ? rows : [rows];
    const today = new Date();
    for (const row of list) {
      if (!row) continue;
      if (row.plannedEnd) {
        const end = new Date(row.plannedEnd);
        const diffDays = Math.ceil((end - today) / (1000 * 60 * 60 * 24));
        row.daysRemaining = diffDays;
      }
    }
  });

  // childCount is filled in a dedicated read of Tasks grouped by parent
  srv.after('READ', Tasks, async (rows, req) => {
    const list = Array.isArray(rows) ? rows : [rows];
    const ids = list.filter(Boolean).map((r) => r.ID);
    if (!ids.length) return;
    const counts = await SELECT.from(Tasks)
      .columns('parent_ID as parentID', 'count(*) as cnt')
      .where({ parent_ID: { in: ids } })
      .groupBy('parent_ID');
    const map = Object.fromEntries(counts.map((c) => [c.parentID, c.cnt]));
    for (const row of list) {
      if (row) row.childCount = map[row.ID] || 0;
    }
  });

  // ---------------------------------------------------------------------
  // Validation
  // ---------------------------------------------------------------------
  srv.before(['CREATE', 'UPDATE'], Tasks, (req) => {
    const { progressPercent } = req.data;
    if (progressPercent != null && (progressPercent < 0 || progressPercent > 100)) {
      req.error(400, 'progressPercent must be between 0 and 100');
    }
  });

  // ---------------------------------------------------------------------
  // Bound action: updateProgress - also auto-flips status when it reaches 100%
  // ---------------------------------------------------------------------
  srv.on('updateProgress', Tasks, async (req) => {
    const taskID = req.params[0].ID ?? req.params[0];
    const { progressPercent } = req.data;

    if (progressPercent < 0 || progressPercent > 100) {
      return req.error(400, 'progressPercent must be between 0 and 100');
    }

    const patch = { progressPercent };
    if (progressPercent === 100) patch.status = 'Completed';
    else if (progressPercent > 0) {
      const current = await SELECT.one.from(Tasks).where({ ID: taskID });
      if (current && current.status === 'NotStarted') patch.status = 'InProgress';
    }

    await UPDATE(Tasks).set(patch).where({ ID: taskID });
    return SELECT.one.from(Tasks).where({ ID: taskID });
  });

  // ---------------------------------------------------------------------
  // Bound action: deleteWithChildren - recursive delete of the sub-tree
  // ---------------------------------------------------------------------
  srv.on('deleteWithChildren', Tasks, async (req) => {
    const taskID = req.params[0].ID ?? req.params[0];

    async function collectIds(rootId) {
      const ids = [rootId];
      const children = await SELECT.from(Tasks).columns('ID').where({ parent_ID: rootId });
      for (const child of children) {
        ids.push(...(await collectIds(child.ID)));
      }
      return ids;
    }

    const idsToDelete = await collectIds(taskID);
    await DELETE.from(Attachments).where({ task_ID: { in: idsToDelete } });
    await DELETE.from(Tasks).where({ ID: { in: idsToDelete } });
    return;
  });

  // ---------------------------------------------------------------------
  // Bound actions: markObsolete / restoreFromObsolete - soft-delete without
  // touching child rows, as an alternative to the hard delete above.
  // ---------------------------------------------------------------------
  srv.on('markObsolete', Tasks, async (req) => {
    const taskID = req.params[0].ID ?? req.params[0];
    await UPDATE(Tasks).set({ status: 'Obsolete' }).where({ ID: taskID });
    return SELECT.one.from(Tasks).where({ ID: taskID });
  });

  srv.on('restoreFromObsolete', Tasks, async (req) => {
    const taskID = req.params[0].ID ?? req.params[0];
    await UPDATE(Tasks).set({ status: 'NotStarted' }).where({ ID: taskID });
    return SELECT.one.from(Tasks).where({ ID: taskID });
  });

  // ---------------------------------------------------------------------
  // Bound action: updateTaskDetails - full-form edit (title, description,
  // priority, status, owner, dates, budget, flags). Only fields actually
  // provided by the caller are patched, so a partial edit form still works.
  // ---------------------------------------------------------------------
  srv.on('updateTaskDetails', Tasks, async (req) => {
    const taskID = req.params[0].ID ?? req.params[0];
    const {
      title, description, priority, status,
      ownerID, plannedStart, plannedEnd, budgetPlanned,
      isCritical, isMilestone
    } = req.data;

    const patch = {};
    if (title !== undefined) patch.title = title;
    if (description !== undefined) patch.description = description;
    if (priority !== undefined) patch.priority = priority;
    if (status !== undefined) patch.status = status;
    if (ownerID !== undefined) patch.owner_ID = ownerID || null;
    if (plannedStart !== undefined) patch.plannedStart = plannedStart;
    if (plannedEnd !== undefined) patch.plannedEnd = plannedEnd;
    if (budgetPlanned !== undefined) patch.budgetPlanned = budgetPlanned;
    if (isCritical !== undefined) patch.isCritical = isCritical;
    if (isMilestone !== undefined) patch.isMilestone = isMilestone;

    if (Object.keys(patch).length) {
      await UPDATE(Tasks).set(patch).where({ ID: taskID });
    }
    return SELECT.one.from(Tasks).where({ ID: taskID });
  });

  // ---------------------------------------------------------------------
  // Custom attachment handling (NOT using the standard Attachments plugin)
  // Files travel as base64 strings over the OData action/function and are
  // persisted as LargeBinary in the PROJECTMGMT_SCHEMA.PROJECTMGMT_ATTACHMENTS table.
  // ---------------------------------------------------------------------
  const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB safety limit for this sample

  srv.on('uploadAttachment', async (req) => {
    const { taskID, fileName, mimeType, fileSize, base64Content } = req.data;

    if (!taskID || !fileName || !base64Content) {
      return req.error(400, 'taskID, fileName and base64Content are required');
    }
    const buffer = Buffer.from(base64Content, 'base64');
    if (buffer.length > MAX_UPLOAD_BYTES) {
      return req.error(413, `File exceeds the ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB limit for this sample`);
    }

    const task = await SELECT.one.from(Tasks).where({ ID: taskID });
    if (!task) return req.error(404, `Task ${taskID} not found`);

    const newAttachment = {
      task_ID: taskID,
      fileName,
      mimeType: mimeType || 'application/octet-stream',
      fileSize: fileSize || buffer.length,
      content: buffer,
      uploadedByName: req.user.id || 'unknown',
    };

    const inserted = await INSERT.into(AttachmentsDb).entries(newAttachment);
    const newID = inserted?.ID || newAttachment.ID;
    const { content, ...safeResult } = await SELECT.one.from(AttachmentsDb).where({ fileName, task_ID: taskID }).orderBy('createdAt desc');
    return safeResult;
  });

  srv.on('downloadAttachment', async (req) => {
    const { attachmentID } = req.data;
    // CAP excludes LargeBinary/LargeString columns from a wildcard SELECT by
    // default (for performance) - "content" must be explicitly requested here,
    // otherwise this comes back undefined even though the column has data.
    const attachment = await SELECT.one
      .from(AttachmentsDb)
      .columns('ID', 'fileName', 'mimeType', 'content')
      .where({ ID: attachmentID });
    if (!attachment) return req.error(404, `Attachment ${attachmentID} not found`);
    const contentBuffer = await streamToBuffer(attachment.content);
    return {
      fileName: attachment.fileName,
      mimeType: attachment.mimeType,
      base64Content: contentBuffer ? contentBuffer.toString('base64') : '',
    };
  });

  srv.on('removeAttachment', async (req) => {
    const { attachmentID } = req.data;
    await DELETE.from(Attachments).where({ ID: attachmentID });
    return;
  });

  // ---------------------------------------------------------------------
  // Session introspection - lets the UI show/hide Admin-only controls
  // ---------------------------------------------------------------------
  srv.on('whoAmI', async (req) => {
    const roles = ['Admin', 'Display'].filter((role) => req.user.is(role));
    return {
      id: req.user.id,
      name: req.user.attr?.name || req.user.id,
      roles,
      isAdmin: req.user.is('Admin'),
    };
  });
});
