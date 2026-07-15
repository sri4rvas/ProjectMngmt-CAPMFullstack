sap.ui.define([], function () {
  "use strict";

  return {
    /** sap-icon per hierarchy node type */
    typeIcon: function (sType) {
      switch (sType) {
        case "Project": return "sap-icon://folder-full";
        case "Phase": return "sap-icon://process";
        case "Task": return "sap-icon://task";
        case "Subtask": return "sap-icon://subtask";
        default: return "sap-icon://document";
      }
    },

    typeState: function (sType) {
      switch (sType) {
        case "Project": return "Information";
        case "Phase": return "None";
        default: return "None";
      }
    },

    /** sap.m.ObjectStatus state color per status enum value */
    statusState: function (sStatus) {
      switch (sStatus) {
        case "Completed": return "Success";
        case "InProgress": return "Information";
        case "AtRisk": return "Warning";
        case "Blocked": return "Error";
        case "Cancelled": return "None";
        case "NotStarted": return "None";
        case "Obsolete": return "None";
        default: return "None";
      }
    },

    statusIcon: function (sStatus) {
      switch (sStatus) {
        case "Completed": return "sap-icon://complete";
        case "InProgress": return "sap-icon://in-progress";
        case "AtRisk": return "sap-icon://alert";
        case "Blocked": return "sap-icon://error";
        case "Cancelled": return "sap-icon://decline";
        case "NotStarted": return "sap-icon://pending";
        case "Obsolete": return "sap-icon://cancel";
        default: return "sap-icon://question-mark";
      }
    },

    priorityState: function (sPriority) {
      switch (sPriority) {
        case "Critical": return "Error";
        case "High": return "Warning";
        case "Medium": return "Information";
        case "Low": return "Success";
        default: return "None";
      }
    },

    priorityIcon: function (sPriority) {
      switch (sPriority) {
        case "Critical": return "sap-icon://high-priority";
        case "High": return "sap-icon://up";
        case "Medium": return "sap-icon://minus";
        case "Low": return "sap-icon://down";
        default: return "sap-icon://minus";
      }
    },

    /** progress bar color state */
    progressState: function (iPercent, sStatus) {
      if (sStatus === "Blocked") return "Error";
      if (sStatus === "AtRisk") return "Warning";
      if (iPercent >= 100) return "Success";
      return "None";
    },

    booleanFlagIcon: function (bValue) {
      return bValue ? "sap-icon://flag" : "";
    },

    booleanFlagColor: function (bValue) {
      return bValue ? "#BB0000" : "";
    },

    milestoneIcon: function (bValue) {
      return bValue ? "sap-icon://milestone" : "";
    },

    /** currency-style formatting for Decimal(15,2) budget columns */
    currencyText: function (fValue, sCurrency) {
      if (fValue === null || fValue === undefined) return "";
      const num = parseFloat(fValue);
      return num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " " + (sCurrency || "USD");
    },

    budgetState: function (fPlanned, fActual) {
      if (fPlanned == null || fActual == null) return "None";
      return parseFloat(fActual) > parseFloat(fPlanned) ? "Error" : "Success";
    },

    healthIcon: function (fScore) {
      if (fScore == null) return "sap-icon://question-mark";
      if (fScore >= 8) return "sap-icon://thumb-up";
      if (fScore >= 5) return "sap-icon://neutral";
      return "sap-icon://thumb-down";
    },

    healthColor: function (fScore) {
      if (fScore == null) return "#6a6d70";
      if (fScore >= 8) return "#107e3e";
      if (fScore >= 5) return "#e9730c";
      return "#bb0000";
    },

    healthText: function (fScore) {
      return fScore == null ? "N/A" : parseFloat(fScore).toFixed(1) + " / 10";
    },

    dateText: function (sDate) {
      if (!sDate) return "";
      const oDate = new Date(sDate);
      if (isNaN(oDate)) return sDate;
      return oDate.toLocaleDateString();
    },

    dateTimeText: function (sDateTime) {
      if (!sDateTime) return "Not yet";
      const oDate = new Date(sDateTime);
      if (isNaN(oDate)) return sDateTime;
      return oDate.toLocaleString();
    },

    daysRemainingText: function (iDays) {
      if (iDays === null || iDays === undefined) return "";
      if (iDays < 0) return Math.abs(iDays) + " days overdue";
      if (iDays === 0) return "Due today";
      return iDays + " days left";
    },

    daysRemainingState: function (iDays) {
      if (iDays === null || iDays === undefined) return "None";
      if (iDays < 0) return "Error";
      if (iDays <= 7) return "Warning";
      return "Success";
    },

    attachmentIcon: function (sMimeType) {
      if (!sMimeType) return "sap-icon://attachment";
      if (sMimeType.indexOf("pdf") > -1) return "sap-icon://pdf-attachment";
      if (sMimeType.indexOf("image") > -1) return "sap-icon://picture";
      if (sMimeType.indexOf("csv") > -1 || sMimeType.indexOf("excel") > -1 || sMimeType.indexOf("sheet") > -1) return "sap-icon://excel-attachment";
      if (sMimeType.indexOf("word") > -1) return "sap-icon://doc-attachment";
      if (sMimeType.indexOf("text") > -1) return "sap-icon://text-align-left";
      return "sap-icon://attachment";
    },

    fileSizeText: function (iBytes) {
      if (!iBytes && iBytes !== 0) return "";
      if (iBytes < 1024) return iBytes + " B";
      if (iBytes < 1024 * 1024) return (iBytes / 1024).toFixed(1) + " KB";
      return (iBytes / (1024 * 1024)).toFixed(1) + " MB";
    },

    attachmentCountText: function (aAttachments) {
      const n = (aAttachments && aAttachments.length) || 0;
      return n === 1 ? "1 file" : n + " files";
    }
  };
});
