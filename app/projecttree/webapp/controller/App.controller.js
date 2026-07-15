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
            uploadPercent: 0
          }),
          "view"
        );

        this._currentStatusFilter = "All";
        this._currentSearch = "";

        this._loadWhoAmI();
        this._loadTasks();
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

        if (sStatus === "All") {
          // Tree view: a search match keeps its ancestor chain for context.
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

          const oTreeModel = this.getView().getModel("tree");
          oTreeModel.setProperty(oContext.getPath() + "/progressPercent", oResult.progressPercent);
          oTreeModel.setProperty(oContext.getPath() + "/status", oResult.status);
          MessageToast.show(this._i18n("msgProgressUpdated"));
        } catch (e) {
          MessageBox.error(e.message);
        }
      },

      onDeleteTask: function () {
        const oDialog = this.byId("taskDetailDialog");
        const oContext = oDialog.getBindingContext("tree");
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
              oDialog.close();
              MessageToast.show(this._i18n("msgTaskDeleted"));
            } catch (e) {
              MessageBox.error(e.message);
            }
          }
        });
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
        const oTreeModel = this.getView().getModel("tree");
        const aData = oTreeModel.getProperty("/tasks");
        remove(aData);
        oTreeModel.setProperty("/tasks", aData);
        if (this._fullTreeData) remove(this._fullTreeData);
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
      // Add new root Project (Admin only)
      // =====================================================================
      onAddProject: async function () {
        if (!this._pNewProjectDialog) {
          this._pNewProjectDialog = Fragment.load({
            id: this.getView().getId(),
            name: "com.demo.projecttree.view.fragments.NewProjectDialog",
            controller: this
          }).then((oDialog) => {
            this.getView().addDependent(oDialog);
            return oDialog;
          });
        }
        const oDialog = await this._pNewProjectDialog;
        oDialog.open();
      },

      onCancelAddProject: function () {
        this.byId("newProjectDialog").close();
      },

      onConfirmAddProject: async function () {
        const sTitle = this.byId("newProjectTitleInput").getValue().trim();
        if (!sTitle) {
          MessageBox.error("Please enter a title");
          return;
        }

        const oModel = this.getOwnerComponent().getModel();
        const oListBinding = oModel.bindList("/Tasks");
        const oContext = oListBinding.create({
          title: sTitle,
          description: this.byId("newProjectDescInput").getValue(),
          type: "Project",
          status: "NotStarted",
          priority: this.byId("newProjectPrioritySelect").getSelectedKey(),
          progressPercent: 0,
          budgetPlanned: this.byId("newProjectBudgetInput").getValue(),
          budgetActual: 0,
          currency: "USD",
          plannedStart: this.byId("newProjectStartDate").getValue(),
          plannedEnd: this.byId("newProjectEndDate").getValue(),
          isCritical: false,
          isMilestone: false
        });

        try {
          await oContext.created();
          const oNewTask = Object.assign({}, oContext.getObject(), {
            children: [],
            attachments: [],
            ownerName: "",
            ownerInitials: ""
          });

          const oTreeModel = this.getView().getModel("tree");
          const aData = oTreeModel.getProperty("/tasks");
          aData.push(oNewTask);
          oTreeModel.setProperty("/tasks", aData);
          if (this._fullTreeData) this._fullTreeData.push(oNewTask);

          this.byId("newProjectDialog").close();
          MessageToast.show("Project created");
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
