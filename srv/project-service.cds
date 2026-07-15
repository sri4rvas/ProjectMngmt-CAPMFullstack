using { projectmgmt as db } from '../db/schema';

/**
 * ProjectService - exposed as OData V4 at /odata/v4/project
 *
 * Access control:
 *   - Display role  -> READ only
 *   - Admin role    -> full CRUD + custom actions (progress update, attachment upload/delete, task delete)
 */
@requires: 'authenticated-user'
service ProjectService {

  @readonly
  entity Employees as projection on db.Employees;

  @restrict: [
    { grant: 'READ', to: 'Display' },
    { grant: '*',    to: 'Admin'   }
  ]
  entity Tasks as projection on db.Tasks {
    *,
    virtual null as childCount   : Integer,
    virtual null as daysRemaining: Integer
  } actions {
    @(requires: 'Admin')
    action updateProgress(progressPercent: Integer) returns Tasks;

    @(requires: 'Admin')
    action deleteWithChildren();

    @(requires: 'Admin')
    action markObsolete() returns Tasks;

    @(requires: 'Admin')
    action restoreFromObsolete() returns Tasks;

    @(requires: 'Admin')
    action updateTaskDetails(
      title         : String,
      description   : String,
      priority      : String,
      status        : String,
      ownerID       : UUID,
      plannedStart  : Date,
      plannedEnd    : Date,
      budgetPlanned : Decimal,
      isCritical    : Boolean,
      isMilestone   : Boolean
    ) returns Tasks;
  };

  @restrict: [
    { grant: 'READ', to: 'Display' },
    { grant: '*',    to: 'Admin'   }
  ]
  entity Attachments as projection on db.Attachments excluding { content };

  // --- Custom, non-standard attachment handling (bound actions/functions) ------------

  @(requires: 'Admin')
  action uploadAttachment(
    taskID        : UUID,
    fileName      : String,
    mimeType      : String,
    fileSize      : Integer,
    base64Content : LargeString
  ) returns Attachments;

  function downloadAttachment(attachmentID: UUID) returns {
    fileName : String;
    mimeType : String;
    base64Content : LargeString;
  };

  @(requires: 'Admin')
  action removeAttachment(attachmentID: UUID);

  // --- Session / role introspection used by the UI to toggle Admin-only controls -----

  function whoAmI() returns {
    id      : String;
    name    : String;
    roles   : many String;
    isAdmin : Boolean;
  };
}
