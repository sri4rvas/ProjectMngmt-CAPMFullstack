# Project & Task Hierarchy — Sample CAPM Application

A complete, runnable **SAP BTP CAPM (Node.js)** sample: a Project/Task hierarchy exposed
via **OData V4**, rendered as a **SAPUI5 tree table** with rich column types, custom
popups, a hand-rolled attachment section, and **XSUAA** role-based security with mocked
local users. Built as a standalone SAP BTP sample (no external architecture framework
applied).

## 1. What's inside

```
project-hierarchy-capm/
├── db/
│   ├── schema.cds                     Data model, namespace "projectmgmt"
│   └── data/                          CSV bootstrap data (loaded into HDB on deploy)
│       ├── projectmgmt-Employees.csv
│       ├── projectmgmt-Tasks.csv
│       └── projectmgmt-Attachments.csv
├── srv/
│   ├── project-service.cds            OData V4 service + @restrict role annotations
│   └── project-service.js             Custom handlers: tree helpers, attachments, roles
├── app/projecttree/                   Freestyle SAPUI5 app
│   ├── package.json                    keywords/main/devDependencies/build:cf/start
│   ├── ui5.yaml                        local `ui5 serve` config
│   ├── ui5-deploy.yaml                 CF build config (ui5-task-zipper -> dist/projecttree.zip)
│   └── webapp/
│       ├── xs-app.json                 app-content routing, read by Work Zone's managed router
│       ├── manifest.json               incl. root-level "sap.cloud.service"
│       ├── Component.js / index.html
│       ├── view/App.view.xml          TreeTable + toolbar + IconTabBar filters
│       ├── view/fragments/
│       │   ├── TaskDetailDialog.fragment.xml     Full detail dialog + attachment panel
│       │   ├── AttachmentsPopover.fragment.xml   Quick-view popover
│       │   └── NewTaskDialog.fragment.xml       Create Project/Phase/Task/Subtask form
│       ├── controller/App.controller.js
│       └── model/formatter.js
├── approuter/                         Single entry point (auth + routing)
├── xs-security.json                   XSUAA scopes/roles: Admin, Display
├── mta.yaml                            BTP Cloud Foundry deployment descriptor
└── package.json                       CAP config + mocked users
```

## 2. Data model & HANA schema

Namespace `projectmgmt` → deployed to HANA Cloud as an **explicitly named schema**,
`PROJECTMGMT_SCHEMA` (set via `hdi-container-name` in `mta.yaml`, resource
`project-hierarchy-hdi-container`) rather than an auto-generated GUID-based container name.

Tables generated: `PROJECTMGMT_EMPLOYEES`, `PROJECTMGMT_TASKS`, `PROJECTMGMT_ATTACHMENTS`.

`Tasks` is a **self-referencing hierarchy** (`parent`/`children`) representing
`Project → Phase → Task → Subtask` at arbitrary depth, and deliberately covers many CDS
data types so the UI can show a variety of column renderings:

| Column           | CDS type        | UI rendering                                   |
|------------------|-----------------|-------------------------------------------------|
| title            | String          | Icon + text, tree node label                    |
| type / status / priority | String enum | `ObjectStatus` with semantic color + icon  |
| owner            | Association     | `Avatar` (initials) + name                      |
| progressPercent  | Integer         | `ProgressIndicator`                             |
| budgetPlanned/Actual | Decimal(15,2)| `ObjectNumber`, red if over budget               |
| plannedStart/End | Date            | Formatted date, `ObjectStatus` color by days left|
| actualEnd        | DateTime        | Formatted date-time                             |
| isCritical / isMilestone | Boolean  | Flag / milestone icons                          |
| healthScore      | Decimal(3,1)    | Thumb up/neutral/down icon + color              |
| attachments      | Composition     | Button with count → popover / dialog panel      |

Sample data loaded from CSV: **2 projects, ~20 tasks (4 levels deep), 6 employees, 3
attachments** (real base64-encoded file content, not placeholders).

## 3. Security: XSUAA + mocked users

`xs-security.json` defines two scopes/role templates: **Admin** (full CRUD, attachment
upload/delete, task delete) and **Display** (read-only). In production the CAP service
uses `kind: xsuaa` (see `package.json` → `cds.requires.auth.[production]`); locally it uses
CAP's built-in mocked-auth strategy, so you can log in as:

| User          | Password        | Role    |
|---------------|-----------------|---------|
| `admin.hart`  | `AdminPass123!` | Admin   |
| `viewer.reed` | `ViewerPass123!`| Display |

The UI calls a custom `whoAmI()` function on login to read `req.user.is('Admin')` and
hides/shows Admin-only buttons (Add Project, Edit Progress, Delete, Upload/Delete
Attachment) accordingly. Service-level access is *also* enforced server-side via
`@restrict` annotations on `Tasks`/`Attachments` and `@(requires:'Admin')` on actions —
the UI hiding buttons is a convenience, not the security boundary.

## 4. Custom attachment handling (no UploadSet/UploadCollection)

Attachments are intentionally **not** built with `sap.m.UploadSet` or the standard
Fiori "Attachments" facet/plugin. Instead:

- Files are stored as `LargeBinary` on `PROJECTMGMT_ATTACHMENTS.CONTENT`.
- Upload: a hidden native `<input type="file">` (via `sap.ui.core.HTML`) is triggered by
  a normal `Button`; a `FileReader` base64-encodes the file client-side and posts it
  through a custom unbound OData action `uploadAttachment(taskID, fileName, mimeType,
  fileSize, base64Content)`. A `ProgressIndicator` shows read progress.
- Download: a custom `downloadAttachment(attachmentID)` **function** returns the base64
  payload; the controller decodes it into a `Blob`, creates an object URL, and triggers
  the download via a programmatically-clicked `<a download>` link.
- Delete: a custom `removeAttachment(attachmentID)` action, gated to Admin.
- The attachment list itself is a plain `sap.m.List` with `CustomListItem`s — icons are
  chosen per MIME type in `formatter.js`.

5 MB upload limit is enforced both client-side and server-side for this sample.

## 5. Hierarchy management: context menu, create/delete/obsolete, full edit

Right-click any tree row (or use the "..." overflow button in the Actions column, for
touch/non-right-click use) to get a context menu whose options adapt to that row's level
and status:

- **Add Phase** — only on a `Project` row
- **Add Task** — only on a `Phase` row
- **Add Subtask** — only on a `Task` row (`Subtask` rows are leaf level, no further nesting)
- **Edit** — opens the detail dialog directly in edit mode
- **Mark Obsolete** / **Restore** — toggles a soft-delete `Obsolete` status (shown as its
  own tab in the status `IconTabBar`) without touching child rows, as an alternative to
  the destructive delete below
- **Delete** — same recursive `deleteWithChildren` action used elsewhere, removing the
  row and its entire subtree

All of the above are Admin-only (bound via `@(requires:'Admin')` server-side, and hidden
client-side via `visible="{view>/isAdmin}"` expressions on each menu item).

Creating a child re-uses one generic dialog (`NewTaskDialog.fragment.xml`) for every
level — the same dialog serves the toolbar's "Add Project" button (root level, no
parent) and all three context-menu "Add ..." actions (with `parent_ID` and `type` set
accordingly), since `Tasks` is a single self-referencing entity regardless of level.

**Full editing**: the detail dialog's "General Information" tab has an **Edit** button
that swaps read-only `Text`/`ObjectStatus` controls for editable `Input`/`Select`/
`DatePicker`/`StepInput`/`CheckBox` counterparts (title, description, status, priority,
owner, planned dates, budget, critical/milestone flags), backed by a new bound action
`updateTaskDetails`. **Cancel** reverts to a snapshot taken when edit mode was entered;
**Save** calls the action and merges the result back into the tree.

Internally, all of these mutations (create, delete, obsolete/restore, field edits,
progress updates) go through a single `_mergeIntoTree`/`_findNodeById` pair in the
controller that always updates the one underlying `_fullTreeData` structure and then
re-derives the currently-displayed (possibly filtered) slice from it — this also fixed a
latent bug where edits made while filtered could be lost on the next filter change.

## 6. UI5 controls used

`Shell`, `App`/`Page`, `Bar` (custom header), `Avatar`, `ObjectStatus`, `IconTabBar` /
`IconTabFilter` (status filter), `SearchField`, `sap.ui.table.TreeTable`, `sap.m.Menu`
(as the table's `contextMenu` aggregation), `ProgressIndicator`, `ObjectNumber`,
`core.Icon`, `Popover`, `Dialog`, `SimpleForm`, `Slider`, `Select`, `DatePicker`,
`StepInput`, `TextArea`, `CheckBox`, `List`/`CustomListItem`/`StandardListItem`,
`MessageBox`, `MessageToast`, `core.HTML` (custom file input).

## 7. Run locally

Two ways to run the UI5 app locally:

**Via CAP (`cds watch`)** — serves the whole project (OData + static UI5 content) together:
```bash
npm install
cds watch
```
- OData service: `http://localhost:4004/odata/v4/project/`
- UI5 app: `http://localhost:4004/projecttree/webapp/index.html`
- When the browser challenges for credentials, use one of the mock users above.

**Via UI5 tooling (`npm start` inside `app/projecttree`)** — for UI5-only frontend work:
```bash
cd app/projecttree
npm install
npm start
```
`ui5.yaml` bundles the SAP Fiori tools middlewares for this mode:
- `fiori-tools-proxy` proxies `/resources` and `/test-resources` to
  `https://sapui5.hana.ondemand.com`, which is why `index.html`'s bootstrap `src` is the
  relative `resources/sap-ui-core.js` (not an absolute CDN URL) — that relative path is
  what lets the proxy middleware actually intercept the request locally.
- `fiori-tools-appreload` live-reloads the browser on changes under `webapp/` (port
  `35729`).

When deployed to BTP (via Work Zone or an approuter), the same relative
`resources/sap-ui-core.js` path is resolved through the `ui5` destination configured on
`project-hierarchy-destination-svc` (pointing at `https://ui5.sap.com`) — so no bootstrap
change is needed between local dev and BTP.

## 8. Build convention: `deploy_mode: html5-repo` + `cds build --production`

`mta.yaml` uses the standard modern CAP build convention:

```yaml
parameters:
  enable-parallel-deployments: true
  deploy_mode: html5-repo
build-parameters:
  before-all:
    - builder: custom
      commands:
        - npx cds build --production
```

This runs `cds build --production` once, up front, compiling `db/` and `srv/` into
`gen/db` and `gen/srv`. The `project-hierarchy-db-deployer` and `project-hierarchy-srv`
modules point at those `gen/` paths (not the raw `db`/`srv` source folders) — that's the
companion change this convention expects; pointing them at the old source paths would
deploy stale/uncompiled artifacts. The UI5 app module (`projecttree`) is deliberately
**not** part of this `cds build` step — it keeps its own separate build via
`ui5-task-zipper` (see §6), since `cds build` and the UI5 build pipeline serve different
purposes here.

> Note the `before-all` command list is exactly `npx cds build --production`, with no
> preceding `npm install`/`npm ci`. That's fine as long as `node_modules` (with
> `@sap/cds-dk`) is already present when `mbt build` runs; if you hit a "cds: command not
> found" error in a clean CI environment, add `npm ci` as a command before it.

## 9. Accessible via SAP Build Work Zone, standard edition

**This is the primary, supported deployment path for this sample** — not the standalone
approuter. SAP Build Work Zone, standard edition, provides its **own managed application
router**; you do not deploy your own approuter for it. What Work Zone actually needs, and
what `mta.yaml` now provisions:

1. The UI5 app deployed into the **HTML5 Application Repository** (`project-hierarchy-html5-repo-host`,
   module `projecttree` + `project-hierarchy-app-deployer`) — unchanged from before.
2. **Subaccount-level destinations** (module `project-hierarchy-destinations`, using
   `parameters.content.subaccount.destinations`, *not* `content.instance...`). This
   distinction matters: Work Zone's Channel Manager only reads subaccount-level
   destinations — an instance-level destination will deploy fine but silently show
   "No data" when you refresh the HTML5 Apps channel.
   - `project-hierarchy-srv-api` → the CAP OData service, using `OAuth2UserTokenExchange`
     against this app's own XSUAA instance, tagged `HTML5.DynamicDestination: true` and
     `HTML5.ForwardAuthToken: true`.
   - `project-hierarchy-html5-repo-host` → lets Work Zone's managed router locate and
     serve the deployed UI5 app content.
   - `project-hierarchy-uaa` → the token-exchange XSUAA destination.
   - All three are tagged `sap.cloud.service: com.demo.projecttree`, which is the key
     that ties the UI5 app to its backend destination as one logical "business solution."
3. An **app-content `xs-app.json`** inside `app/projecttree/webapp/` (alongside
   `manifest.json`) — this is what Work Zone's managed router reads to know that calls to
   `/odata/*` from this specific app should be forwarded to the `project-hierarchy-srv-api`
   destination. Since it lives under `webapp/`, the normal UI5 build process copies it into
   `dist/` on its own — no `ui5-task-zipper` `additionalFiles` entry needed for it. It's a
   different file from `approuter/xs-app.json`.
4. `manifest.json` now has a root-level `"sap.cloud": {"service": "com.demo.projecttree"}`
   matching the destinations' `sap.cloud.service` tag.
5. The UI5 module's `app/projecttree/package.json` follows the standard SAP Fiori-tools/CAP
   scaffold — `keywords`, `main: "webapp/index.html"`, and the `devDependencies`/`scripts`
   pair that actually make a Cloud Foundry-ready build:
   ```json
   "scripts": {
     "build:cf": "ui5 build --clean-dest --config ui5-deploy.yaml --include-task generateCachebusterInfo",
     "start": "ui5 serve --config=ui5.yaml --open index.html"
   }
   ```
   `build:cf` runs against `ui5-deploy.yaml` (not the plain `ui5.yaml` used for local
   `start`), which wires up the `ui5-task-zipper` custom task to produce
   `dist/projecttree.zip` — which is exactly the artifact `mta.yaml`'s `projecttree`
   module expects. `mta.yaml` calls `npm run build:cf` (not a generic `build` script)
   for this reason. Both `ui5.yaml` and `ui5-deploy.yaml` also set
   `resources.configuration.propertiesFileSourceEncoding: UTF-8` at the top level (a
   sibling of `builder`, not nested under it) so `i18n.properties` is read/written as UTF-8.

### Deploy and register the tile

```bash
npm install
cds build --production
mbt build
cf deploy mta_archives/project-hierarchy-capm_1.0.0.mtar
```

Then, in the BTP cockpit:

1. Open **SAP Build Work Zone, standard edition** → **Channel Manager** → refresh the
   **HTML5 Apps** channel. Your app should now appear (if it doesn't, double-check the
   destinations landed at subaccount level, not instance level).
2. Go to **Content Manager** → **Content Explorer** → **HTML5 Apps**, select the
   `projecttree` app, and **Add** it.
3. Create/edit a **Group** and a **Role** (or use the built-in **Everyone** role) and
   assign the app tile to it, so end users actually see it on their launchpad.
4. Create or edit a **Site**, and make sure the group/role above is included.
5. Separately, assign users to the **ProjectHierarchy_Admin** / **ProjectHierarchy_Viewer**
   role collections (Security → Role Collections) — this is what drives the app's
   Admin/Display authorization, independent of whether they can merely *see* the tile.

> Tip: rather than hand-editing `mta.yaml`, SAP's CAP tooling can scaffold this exact
> Work Zone wiring for you (`cds add workzone-standard` from the project root, or via
> the Business Application Studio "Deployment Configuration" wizard, choosing
> "SAP Build Work Zone, standard edition"). If you use it, diff its output against this
> `mta.yaml` — generator versions occasionally change property names.

### The `approuter/` folder is now optional

It's kept in this package only as an alternative if you ever want to run the app
**standalone**, outside of Work Zone (e.g. for a quick demo without a launchpad). To use
it that way, add its module back into `mta.yaml`'s `modules:` section (a
`approuter.nodejs` module requiring `srv-api` as a destination with `forwardAuthToken:
true`, plus `project-hierarchy-html5-repo-host`/`-runtime`), the way the original version
of this sample did. Don't deploy both the standalone approuter *and* the Work Zone
destinations at the same time unless you know you want two separate entry points — it's
one or the other for a given subaccount setup.

## 10. Notes / things to adapt for a real project

- The client builds the tree by reading the flat `Tasks` collection once and nesting it
  in JS (`_buildTree` in `App.controller.js`); fine for hundreds of rows, but a
  very large hierarchy would want server-side paging per level instead.
- `uploadAttachment`/`downloadAttachment` base64-encode over OData, which is simple and
  dependency-free but has ~33% payload overhead — for large files, a streaming
  multipart endpoint would be more efficient.
- Optimistic local updates (e.g. after `updateProgress`, `uploadAttachment`) patch the
  client-side tree model directly rather than re-fetching from the server; add a refresh
  path if you need strict consistency across multiple concurrent users.
