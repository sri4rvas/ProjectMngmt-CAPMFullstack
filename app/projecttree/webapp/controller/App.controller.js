sap.ui.define(
  [
    "sap/ui/core/mvc/Controller",
    "sap/ui/model/json/JSONModel",
    "sap/m/MessageToast",
    "sap/m/MessageBox",
    "sap/ui/core/Fragment"
  ],
  function (Controller, JSONModel, MessageToast, MessageBox, Fragment) {
    "use strict";

    return Controller.extend("com.demo.projecttree.controller.App", {
      // =====================================================================
      // Lifecycle
      // =====================================================================
      onInit: function () {
        this.getView().setModel(
          new JSONModel({
            isAdmin: false,
            userName: "",
            userInitials: "",
            uploadInProgress: false,
            uploadPercent: 0,
            dialogEditMode: false,
            employees: [],
            newNodeDialogTitle: ""
          }),
          "view"
        );

        this._currentStatusFilter = "All";
        this._currentSearch = "";

        this._loadWhoAmI();
        this._loadTasks();
        this._loadEmployees();
      },

      // =====================================================================
      // Data loading: flat OData -> nested "tree" JSON model
      // =====================================================================
      _loadWhoAmI: async function () {
        const oModel = this.getOwnerComponent().getModel();
        try {
          const oOperation = oModel.bindContext("/whoAmI(...)");
          await oOperation.execute();
          const oResult = oOperation.getBoundContext().getObject();
          const oViewModel = this.getView().getModel("view");
          oViewModel.setProperty("/isAdmin", !!oResult.isAdmin);
          oViewModel.setProperty("/userName", oResult.name || oResult.id || "");
          oViewModel.setProperty("/userInitials", this._initials(oResult.name || oResult.id));
        } catch (e) {
          MessageToast.show("Could not determine user role: " + e.message);
        }
      },

      _initials: function (sName) {
        if (!sName) return "?";
        const aParts = sName.replace(/[._]/g, " ").split(" ").filter(Boolean);
        return aParts.slice(0, 2).map((p) => p[0].toUpperCase()).join("");
      },

      _loadEmployees: async function () {
        const oModel = this.getOwnerComponent().getModel();
        try {
          const oListBinding = oModel.bindList("/Employees", null, null, null, {
            $select: "ID,firstName,lastName,isActive"
          });
          const aContexts = await oListBinding.requestContexts(0, 500);
          const aEmployees = aContexts.map((c) => c.getObject()).filter((e) => e.isActive !== false);
          this.getView().getModel("view").setProperty("/employees", aEmployees);
        } catch (e) {
          MessageToast.show("Could not load employees: " + e.message);
        }
      },

      _loadTasks: async function () {
        const oModel = this.getOwnerComponent().getModel();

        try {
          const oListBinding = oModel.bindList("/Tasks", null, null, null, {
            $expand: "owner($select=firstName,lastName,avatarInitials),attachments($select=ID,fileName,mimeType,fileSize,uploadedByName)"
          });
          const aContexts = await oListBinding.requestContexts(0, 5000);
          const aFlat = aContexts.map((c) => c.getObject());
          this._buildTree(aFlat);
        } catch (e) {
          MessageBox.error("Could not load tasks: " + e.message);
        }
      },

      _buildTree: function (aFlat) {
        const mById = {};
        aFlat.forEach((oTask) => {
          mById[oTask.ID] = Object.assign({}, oTask, {
            children: [],
            attachments: oTask.attachments || [],
            ownerName: oTask.owner ? `${oTask.owner.firstName} ${oTask.owner.lastName}` : "",
            ownerInitials: (oTask.owner && oTask.owner.avatarInitials) || ""
          });
        });

        const aRoots = [];
        aFlat.forEach((oTask) => {
          const oNode = mById[oTask.ID];
          if (oTask.parent_ID && mById[oTask.parent_ID]) {
            mById[oTask.parent_ID].children.push(oNode);
          } else {
            aRoots.push(oNode);
          }
        });

        this._sortTree(aRoots);
        this._fullTreeData = aRoots;

        const oTreeModel = new JSONModel({ tasks: aRoots });
        oTreeModel.setSizeLimit(10000);
        this.getView().setModel(oTreeModel, "tree");

        const oTreeTable = this.byId("taskTreeTable");
        if (oTreeTable) oTreeTable.expandToLevel(1);
      },

      _sortTree: function (aNodes) {
        aNodes.sort((a, b) => (a.title || "").localeCompare(b.title || ""));
        aNodes.forEach((oNode) => this._sortTree(oNode.children || []));
      },

      _i18n: function (sKey) {
        return this.getView().getModel("i18n").getResourceBundle().getText(sKey);
      },

      // =====================================================================
      // Toolbar: expand/collapse, search, status filter
      // =====================================================================
      onExpandAll: function () {
        this.byId("taskTreeTable").expandToLevel(10);
      },

      onCollapseAll: function () {
        this.byId("taskTreeTable").collapseAll();
      },

      onSearch: function (oEvent) {
        this._currentSearch = (oEvent.getParameter("newValue") || "").toLowerCase();
        this._applyFilters();
      },

      onStatusFilterSelect: function (oEvent) {
        this._currentStatusFilter = oEvent.getParameter("key");
        this._applyFilters();
      },

      _applyFilters: function () {
        if (!this._fullTreeData) return;
        const sQuery = this._currentSearch || "";
        const sStatus = this._currentStatusFilter || "All";

        let aResult;

        if (sStatus === "All" && !sQuery) {
          // No filtering at all - keep the SAME object references as
          // _fullTreeData, so in-place edits (progress, attachments, field
          // edits) made via a row's binding path stay in sync with the
          // underlying data instead of being lost on the next filter change.
          aResult = this._fullTreeData;
        } else if (sStatus === "All") {
          // Search only: a match keeps its ancestor chain for context.
          const filterNodes = (aNodes) =>
            aNodes.reduce((aAcc, oNode) => {
              const aChildren = filterNodes(oNode.children || []);
              const bMatchesSearch = !sQuery || (oNode.title || "").toLowerCase().includes(sQuery);
              if (bMatchesSearch || aChildren.length) {
                aAcc.push(Object.assign({}, oNode, { children: aChildren }));
              }
              return aAcc;
            }, []);
          aResult = filterNodes(this._fullTreeData);
        } else {
          // Strict status filter: flat list of ONLY the rows whose own status
          // matches - no ancestor padding, no child nesting (per user's choice).
          const aFlatMatches = [];
          const collect = (aNodes) => {
            aNodes.forEach((oNode) => {
              const bMatchesSearch = !sQuery || (oNode.title || "").toLowerCase().includes(sQuery);
              if (oNode.status === sStatus && bMatchesSearch) {
                aFlatMatches.push(Object.assign({}, oNode, { children: [] }));
              }
              collect(oNode.children || []);
            });
          };
          collect(this._fullTreeData);
          aResult = aFlatMatches;
        }

        this.getView().getModel("tree").setProperty("/tasks", aResult);
        this.byId("taskTreeTable").expandToLevel(10);
      },

      /** Find a node object (the live reference inside _fullTreeData) by ID. */
      _findNodeById: function (sId, aNodes) {
        aNodes = aNodes || this._fullTreeData || [];
        for (const oNode of aNodes) {
          if (oNode.ID === sId) return oNode;
          const oFound = this._findNodeById(sId, oNode.children || []);
          if (oFound) return oFound;
        }
        return null;
      },

      /** Merge a partial result (e.g. from a bound action) into the live
       * _fullTreeData node with the same ID, then refresh the displayed slice. */
      _mergeIntoTree: function (sId, oPatch) {
        const oNode = this._findNodeById(sId);
        if (oNode) Object.assign(oNode, oPatch);
        this._applyFilters();
      },

      // =====================================================================
      // Detail dialog (SimpleForm + progress slider + custom attachment panel)
      // =====================================================================
      onOpenDetails: function (oEvent) {
        const oContext = oEvent.getSource().getBindingContext("tree");
        this._openDetailDialog(oContext);
      },

      onOpenDetailsFromPopover: function () {
        this.byId("attachmentsPopover").close();
        this._openDetailDialog(this._currentPopoverContext);
      },

      _openDetailDialog: async function (oContext) {
        if (!this._pDetailDialog) {
          this._pDetailDialog = Fragment.load({
            id: this.getView().getId(),
            name: "com.demo.projecttree.view.fragments.TaskDetailDialog",
            controller: this
          }).then((oDialog) => {
            this.getView().addDependent(oDialog);
            return oDialog;
          });
        }
        const oDialog = await this._pDetailDialog;
        oDialog.setBindingContext(oContext, "tree");
        this.getView().getModel("view").setProperty("/dialogEditMode", false);
        this._editBackup = null;
        oDialog.open();
      },

      onCloseDetails: function () {
        this.byId("taskDetailDialog").close();
      },

      onSaveProgress: async function () {
        const oDialog = this.byId("taskDetailDialog");
        const oContext = oDialog.getBindingContext("tree");
        const oTask = oContext.getObject();
        const iValue = Math.round(this.byId("progressSlider").getValue());
        const oModel = this.getOwnerComponent().getModel();

        try {
          const oOperation = oModel.bindContext(`/Tasks(ID='${oTask.ID}')/ProjectService.updateProgress(...)`);
          oOperation.setParameter("progressPercent", iValue);
          await oOperation.execute();
          const oResult = oOperation.getBoundContext().getObject();

          this._mergeIntoTree(oTask.ID, { progressPercent: oResult.progressPercent, status: oResult.status });
          MessageToast.show(this._i18n("msgProgressUpdated"));
        } catch (e) {
          MessageBox.error(e.message);
        }
      },

      onEnterEditMode: function () {
        const oDialog = this.byId("taskDetailDialog");
        const oContext = oDialog.getBindingContext("tree");
        // Shallow backup of editable fields so Cancel can revert them.
        this._editBackup = Object.assign({}, oContext.getObject());
        this.getView().getModel("view").setProperty("/dialogEditMode", true);
      },

      onCancelEditMode: function () {
        const oDialog = this.byId("taskDetailDialog");
        const oContext = oDialog.getBindingContext("tree");
        if (this._editBackup) {
          const oTreeModel = this.getView().getModel("tree");
          Object.keys(this._editBackup).forEach((sKey) => {
            oTreeModel.setProperty(oContext.getPath() + "/" + sKey, this._editBackup[sKey]);
          });
        }
        this._editBackup = null;
        this.getView().getModel("view").setProperty("/dialogEditMode", false);
      },

      onSaveTaskDetails: async function () {
        const oDialog = this.byId("taskDetailDialog");
        const oContext = oDialog.getBindingContext("tree");
        const oTask = oContext.getObject();
        const oModel = this.getOwnerComponent().getModel();

        try {
          const oOperation = oModel.bindContext(`/Tasks(ID='${oTask.ID}')/ProjectService.updateTaskDetails(...)`);
          oOperation.setParameter("title", oTask.title);
          oOperation.setParameter("description", oTask.description || "");
          oOperation.setParameter("priority", oTask.priority);
          oOperation.setParameter("status", oTask.status);
          oOperation.setParameter("ownerID", oTask.owner_ID || null);
          oOperation.setParameter("plannedStart", oTask.plannedStart || null);
          oOperation.setParameter("plannedEnd", oTask.plannedEnd || null);
          oOperation.setParameter("budgetPlanned", oTask.budgetPlanned || 0);
          oOperation.setParameter("isCritical", !!oTask.isCritical);
          oOperation.setParameter("isMilestone", !!oTask.isMilestone);
          await oOperation.execute();
          const oResult = oOperation.getBoundContext().getObject();

          // Refresh owner display name/initials from the selected employee.
          const aEmployees = this.getView().getModel("view").getProperty("/employees") || [];
          const oOwner = aEmployees.find((e) => e.ID === oResult.owner_ID);

          this._mergeIntoTree(oTask.ID, Object.assign({}, oResult, {
            ownerName: oOwner ? `${oOwner.firstName} ${oOwner.lastName}` : "",
            ownerInitials: oOwner ? this._initials(`${oOwner.firstName} ${oOwner.lastName}`) : ""
          }));

          this._editBackup = null;
          this.getView().getModel("view").setProperty("/dialogEditMode", false);
          MessageToast.show("Task updated successfully");
        } catch (e) {
          MessageBox.error(e.message);
        }
      },

      onDeleteTask: function () {
        const oDialog = this.byId("taskDetailDialog");
        const oContext = oDialog.getBindingContext("tree");
        this._confirmAndDeleteTask(oContext, () => oDialog.close());
      },

      onDeleteFromMenu: function (oEvent) {
        const oContext = oEvent.getSource().getBindingContext("tree");
        this._confirmAndDeleteTask(oContext);
      },

      _confirmAndDeleteTask: function (oContext, fnAfterDelete) {
        const oTask = oContext.getObject();

        MessageBox.warning(this._i18n("msgConfirmDeleteTask"), {
          actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL],
          emphasizedAction: MessageBox.Action.DELETE,
          onClose: async (sAction) => {
            if (sAction !== MessageBox.Action.DELETE) return;
            const oModel = this.getOwnerComponent().getModel();
            try {
              const oOperation = oModel.bindContext(`/Tasks(ID='${oTask.ID}')/ProjectService.deleteWithChildren(...)`);
              await oOperation.execute();
              this._removeNodeFromTree(oTask.ID);
              if (fnAfterDelete) fnAfterDelete();
              MessageToast.show(this._i18n("msgTaskDeleted"));
            } catch (e) {
              MessageBox.error(e.message);
            }
          }
        });
      },

      onMarkObsoleteFromMenu: async function (oEvent) {
        const oContext = oEvent.getSource().getBindingContext("tree");
        const oTask = oContext.getObject();
        const oModel = this.getOwnerComponent().getModel();
        try {
          const oOperation = oModel.bindContext(`/Tasks(ID='${oTask.ID}')/ProjectService.markObsolete(...)`);
          await oOperation.execute();
          const oResult = oOperation.getBoundContext().getObject();
          this._mergeIntoTree(oTask.ID, { status: oResult.status });
          MessageToast.show(`"${oTask.title}" marked obsolete`);
        } catch (e) {
          MessageBox.error(e.message);
        }
      },

      onRestoreFromMenu: async function (oEvent) {
        const oContext = oEvent.getSource().getBindingContext("tree");
        const oTask = oContext.getObject();
        const oModel = this.getOwnerComponent().getModel();
        try {
          const oOperation = oModel.bindContext(`/Tasks(ID='${oTask.ID}')/ProjectService.restoreFromObsolete(...)`);
          await oOperation.execute();
          const oResult = oOperation.getBoundContext().getObject();
          this._mergeIntoTree(oTask.ID, { status: oResult.status });
          MessageToast.show(`"${oTask.title}" restored`);
        } catch (e) {
          MessageBox.error(e.message);
        }
      },

      onEditFromMenu: async function (oEvent) {
        const oContext = oEvent.getSource().getBindingContext("tree");
        await this._openDetailDialog(oContext);
        this.onEnterEditMode();
      },

      onOpenRowMenu: function (oEvent) {
        const oButton = oEvent.getSource();
        const oContext = oButton.getBindingContext("tree");
        const oMenu = this.byId("taskTreeTable").getContextMenu();
        if (oMenu) {
          oMenu.setBindingContext(oContext, "tree");
          oMenu.openBy(oButton);
        }
      },

      /** Explicitly wire the right-clicked row's context onto the context
       * menu before it opens - done manually (not relying on implicit
       * framework propagation) so per-item visibility bindings are reliable. */
      onBeforeOpenContextMenu: function (oEvent) {
        const oTreeTable = this.byId("taskTreeTable");
        const iRowIndex = oEvent.getParameter("rowIndex");
        const oRowContext = oTreeTable.getContextByIndex(iRowIndex);
        const oMenu = oEvent.getParameter("contextMenu") || this.byId("taskTreeTable").getContextMenu();
        if (oRowContext && oMenu) {
          oMenu.setBindingContext(oRowContext, "tree");
        } else {
          // No row under the pointer (e.g. right-click on empty area) - block the menu.
          oEvent.preventDefault();
        }
      },

      _removeNodeFromTree: function (sTaskId) {
        const remove = (aNodes) => {
          const iIdx = aNodes.findIndex((n) => n.ID === sTaskId);
          if (iIdx > -1) {
            aNodes.splice(iIdx, 1);
            return true;
          }
          return aNodes.some((n) => remove(n.children || []));
        };
        if (this._fullTreeData) remove(this._fullTreeData);
        this._applyFilters();
      },

      // =====================================================================
      // Attachments quick-view popover (from the tree row button)
      // =====================================================================
      onOpenAttachmentsPopover: async function (oEvent) {
        const oSource = oEvent.getSource();
        const oContext = oSource.getBindingContext("tree");
        if (!this._pAttachmentsPopover) {
          this._pAttachmentsPopover = Fragment.load({
            id: this.getView().getId(),
            name: "com.demo.projecttree.view.fragments.AttachmentsPopover",
            controller: this
          }).then((oPopover) => {
            this.getView().addDependent(oPopover);
            return oPopover;
          });
        }
        const oPopover = await this._pAttachmentsPopover;
        oPopover.setBindingContext(oContext, "tree");
        this._currentPopoverContext = oContext;
        oPopover.openBy(oSource);
      },

      // =====================================================================
      // Custom attachment upload (NOT using sap.m.UploadSet / UploadCollection)
      // A hidden native <input type="file"> + FileReader base64-encodes the
      // file and posts it through the custom "uploadAttachment" OData action.
      // =====================================================================
      onTriggerFileSelect: function () {
        const oInput = document.getElementById("hiddenFileInput");
        if (oInput) oInput.click();
      },

      onFileInputRendered: function () {
        const oInput = document.getElementById("hiddenFileInput");
        if (oInput && !oInput._boundChangeHandler) {
          oInput._boundChangeHandler = true;
          oInput.addEventListener("change", this._handleFileSelected.bind(this));
        }
      },

      _handleFileSelected: function (oEvent) {
        const oFile = oEvent.target.files && oEvent.target.files[0];
        oEvent.target.value = ""; // allow re-selecting the same file later
        if (!oFile) return;

        if (oFile.size > 5 * 1024 * 1024) {
          MessageBox.error(this._i18n("msgFileTooLarge"));
          return;
        }

        const oDialog = this.byId("taskDetailDialog");
        const oContext = oDialog.getBindingContext("tree");
        const oTask = oContext.getObject();
        const oViewModel = this.getView().getModel("view");

        oViewModel.setProperty("/uploadInProgress", true);
        oViewModel.setProperty("/uploadPercent", 0);

        const oReader = new FileReader();
        oReader.onprogress = (e) => {
          if (e.lengthComputable) {
            oViewModel.setProperty("/uploadPercent", Math.round((e.loaded / e.total) * 100));
          }
        };
        oReader.onload = async () => {
          const sBase64 = oReader.result.split(",")[1];
          const oModel = this.getOwnerComponent().getModel();
          try {
            const oOperation = oModel.bindContext("/uploadAttachment(...)");
            oOperation.setParameter("taskID", oTask.ID);
            oOperation.setParameter("fileName", oFile.name);
            oOperation.setParameter("mimeType", oFile.type || "application/octet-stream");
            oOperation.setParameter("fileSize", oFile.size);
            oOperation.setParameter("base64Content", sBase64);
            await oOperation.execute();
            const oNewAttachment = oOperation.getBoundContext().getObject();

            const oTreeModel = this.getView().getModel("tree");
            const sPath = oContext.getPath() + "/attachments";
            const aAttachments = (oTreeModel.getProperty(sPath) || []).concat([oNewAttachment]);
            oTreeModel.setProperty(sPath, aAttachments);

            MessageToast.show(this._i18n("msgAttachmentUploaded"));
          } catch (e) {
            MessageBox.error(e.message);
          } finally {
            oViewModel.setProperty("/uploadInProgress", false);
          }
        };
        oReader.readAsDataURL(oFile);
      },

      onDownloadAttachment: async function (oEvent) {
        const oContext = oEvent.getSource().getBindingContext("tree");
        const oAttachment = oContext.getObject();
        const oModel = this.getOwnerComponent().getModel();

        try {
          const oOperation = oModel.bindContext("/downloadAttachment(...)");
          oOperation.setParameter("attachmentID", oAttachment.ID);
          await oOperation.execute();
          const oResult = oOperation.getBoundContext().getObject();

          const sByteChars = atob(oResult.base64Content);
          const aByteNumbers = new Array(sByteChars.length);
          for (let i = 0; i < sByteChars.length; i++) aByteNumbers[i] = sByteChars.charCodeAt(i);
          const oBlob = new Blob([new Uint8Array(aByteNumbers)], { type: oResult.mimeType || "application/octet-stream" });

          const sUrl = URL.createObjectURL(oBlob);
          const oLink = document.createElement("a");
          oLink.href = sUrl;
          oLink.download = oResult.fileName;
          document.body.appendChild(oLink);
          oLink.click();
          document.body.removeChild(oLink);
          URL.revokeObjectURL(sUrl);
        } catch (e) {
          MessageBox.error(e.message);
        }
      },

      onDeleteAttachment: function (oEvent) {
        const oContext = oEvent.getSource().getBindingContext("tree");
        const oAttachment = oContext.getObject();
        const sAttachmentsPath = oContext.getPath().substring(0, oContext.getPath().lastIndexOf("/attachments/") + "/attachments".length);

        MessageBox.warning(this._i18n("msgConfirmDeleteAttachment"), {
          actions: [MessageBox.Action.DELETE, MessageBox.Action.CANCEL],
          emphasizedAction: MessageBox.Action.DELETE,
          onClose: async (sAction) => {
            if (sAction !== MessageBox.Action.DELETE) return;
            const oModel = this.getOwnerComponent().getModel();
            try {
              const oOperation = oModel.bindContext("/removeAttachment(...)");
              oOperation.setParameter("attachmentID", oAttachment.ID);
              await oOperation.execute();

              const oTreeModel = this.getView().getModel("tree");
              const aAttachments = (oTreeModel.getProperty(sAttachmentsPath) || []).filter((a) => a.ID !== oAttachment.ID);
              oTreeModel.setProperty(sAttachmentsPath, aAttachments);

              MessageToast.show(this._i18n("msgAttachmentDeleted"));
            } catch (e) {
              MessageBox.error(e.message);
            }
          }
        });
      },

      // =====================================================================
      // Add Project / Phase / Task / Subtask (Admin only) - one generic
      // dialog reused for every hierarchy level.
      // =====================================================================
      _childTypeOf: {
        Project: "Phase",
        Phase: "Task",
        Task: "Subtask"
      },

      onAddProject: function () {
        this._openNewChildDialog(null, "Project");
      },

      onAddChildFromMenu: function (oEvent) {
        const oContext = oEvent.getSource().getBindingContext("tree");
        const oParent = oContext.getObject();
        const sChildType = this._childTypeOf[oParent.type];
        if (!sChildType) return;
        this._openNewChildDialog(oParent.ID, sChildType);
      },

      _openNewChildDialog: async function (sParentID, sChildType) {
        this._pendingParentID = sParentID;
        this._pendingChildType = sChildType;

        const mDialogTitles = {
          Project: this._i18n("addProject"),
          Phase: this._i18n("menuAddPhase"),
          Task: this._i18n("menuAddTask"),
          Subtask: this._i18n("menuAddSubtask")
        };
        this.getView().getModel("view").setProperty("/newNodeDialogTitle", mDialogTitles[sChildType] || "Add");

        if (!this._pNewTaskDialog) {
          this._pNewTaskDialog = Fragment.load({
            id: this.getView().getId(),
            name: "com.demo.projecttree.view.fragments.NewTaskDialog",
            controller: this
          }).then((oDialog) => {
            this.getView().addDependent(oDialog);
            return oDialog;
          });
        }
        const oDialog = await this._pNewTaskDialog;

        // Reset the form fields for a clean entry each time.
        this.byId("newTaskTitleInput").setValue("");
        this.byId("newTaskDescInput").setValue("");
        this.byId("newTaskPrioritySelect").setSelectedKey("Medium");
        this.byId("newTaskOwnerSelect").setSelectedKey("");
        this.byId("newTaskStartDate").setValue("");
        this.byId("newTaskEndDate").setValue("");
        this.byId("newTaskBudgetInput").setValue(10000);

        oDialog.open();
      },

      onCancelAddChild: function () {
        this.byId("newTaskDialog").close();
      },

      onConfirmAddChild: async function () {
        const sTitle = this.byId("newTaskTitleInput").getValue().trim();
        if (!sTitle) {
          MessageBox.error("Please enter a title");
          return;
        }

        const oModel = this.getOwnerComponent().getModel();
        const oListBinding = oModel.bindList("/Tasks");
        const oContext = oListBinding.create({
          title: sTitle,
          description: this.byId("newTaskDescInput").getValue(),
          type: this._pendingChildType,
          status: "NotStarted",
          priority: this.byId("newTaskPrioritySelect").getSelectedKey(),
          owner_ID: this.byId("newTaskOwnerSelect").getSelectedKey() || null,
          progressPercent: 0,
          budgetPlanned: this.byId("newTaskBudgetInput").getValue(),
          budgetActual: 0,
          currency: "USD",
          plannedStart: this.byId("newTaskStartDate").getValue() || null,
          plannedEnd: this.byId("newTaskEndDate").getValue() || null,
          parent_ID: this._pendingParentID || null,
          isCritical: false,
          isMilestone: false
        });

        try {
          await oContext.created();
          const aEmployees = this.getView().getModel("view").getProperty("/employees") || [];
          const oOwner = aEmployees.find((e) => e.ID === oContext.getObject().owner_ID);

          const oNewNode = Object.assign({}, oContext.getObject(), {
            children: [],
            attachments: [],
            ownerName: oOwner ? `${oOwner.firstName} ${oOwner.lastName}` : "",
            ownerInitials: oOwner ? this._initials(`${oOwner.firstName} ${oOwner.lastName}`) : ""
          });

          if (this._pendingParentID) {
            const oParentNode = this._findNodeById(this._pendingParentID);
            if (oParentNode) {
              oParentNode.children = oParentNode.children || [];
              oParentNode.children.push(oNewNode);
            }
          } else if (this._fullTreeData) {
            this._fullTreeData.push(oNewNode);
          }
          this._applyFilters();
          this.byId("taskTreeTable").expandToLevel(10);

          this.byId("newTaskDialog").close();
          MessageToast.show(`${this._pendingChildType} created`);
        } catch (e) {
          MessageBox.error(e.message);
        }
      },

      // =====================================================================
      // Logout - routed through the approuter's standard logout path
      // =====================================================================
      onLogout: function () {
        window.location.href = "/logout";
      }
    });
  }
);
