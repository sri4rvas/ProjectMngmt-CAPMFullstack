/**
 * Data model for the Project / Task Hierarchy sample.
 *
 * Namespace "projectmgmt" -> deployed to HANA Cloud as schema PROJECTMGMT_SCHEMA
 * (see mta.yaml -> resources -> project-hierarchy-hdi-container -> hdi-container-name).
 *
 * Tables generated:
 *   PROJECTMGMT_SCHEMA.PROJECTMGMT_EMPLOYEES
 *   PROJECTMGMT_SCHEMA.PROJECTMGMT_TASKS
 *   PROJECTMGMT_SCHEMA.PROJECTMGMT_ATTACHMENTS
 */
namespace projectmgmt;

using { cuid, managed } from '@sap/cds/common';

/** Simple master data used to show "Owner" on tree rows (association / lookup data type) */
entity Employees : cuid {
  firstName      : String(60)  not null;
  lastName       : String(60)  not null;
  email          : String(120);
  jobTitle       : String(80);
  avatarInitials : String(4);   // used to render sap.m.Avatar initials
  isActive       : Boolean default true;
}

/**
 * Self-referencing hierarchy: Project -> Phase -> Task -> Subtask (unlimited depth).
 * A single entity keeps the tree logic simple and lets the UI5 TreeTable recurse
 * on the same "children" composition regardless of level.
 */
entity Tasks : cuid, managed {
  parent            : Association to Tasks;                 // self-association -> tree edge
  children          : Composition of many Tasks on children.parent = $self;

  title             : String(160) not null;                 // String
  description       : String(2000);                         // long String
  type              : String(10) enum {
                          Project; Phase; Task; Subtask;
                        } default 'Task';                    // enum / categorical
  status            : String(20) enum {
                          NotStarted = 'Not Started';
                          InProgress = 'In Progress';
                          AtRisk     = 'At Risk';
                          Blocked;
                          Completed;
                          Cancelled;
                          Obsolete;
                        } default 'NotStarted';               // enum, drives icon + color
  priority          : String(10) enum { Low; Medium; High; Critical; } default 'Medium';

  owner             : Association to Employees;              // association / navigation

  progressPercent   : Integer default 0;                      // Integer -> ProgressIndicator
  budgetPlanned     : Decimal(15,2);                          // Decimal -> currency formatting
  budgetActual      : Decimal(15,2);
  currency          : String(3) default 'USD';

  plannedStart      : Date;                                   // Date
  plannedEnd        : Date;
  actualStart       : Date;
  actualEnd         : DateTime;                                // DateTime

  isCritical        : Boolean default false;                  // Boolean -> flag icon
  isMilestone       : Boolean default false;

  healthScore       : Decimal(3,1);                           // Decimal 0.0-10.0
  tags              : String(200);

  attachments       : Composition of many Attachments on attachments.task = $self;
}

/**
 * Attachments are modelled as plain CDS data (LargeBinary column) and served through
 * custom actions/functions in the service layer - intentionally NOT using the
 * out-of-the-box "Attachments"/UploadCollection plugin, so the UI can render its own
 * custom attachment section (list + custom upload button + FileReader based upload).
 */
entity Attachments : cuid, managed {
  task           : Association to Tasks not null;
  fileName       : String(255) not null;
  mimeType       : String(100);
  fileSize       : Integer;                                    // bytes
  description    : String(500);
  content        : LargeBinary;                                // actual bytes, base64 in CSV
  uploadedByName : String(120);
}
