# The new CRM: guide for the Administrator

This guide is for the Administrator. It covers what only you can do in the new CRM:

1. **Settings → CRM**: the exchange rate, the services in the CRM, and the renewal settings.
2. **Services & checklists**: the checklists that become each project's tasks.
3. **Leave out of figures** on a client, in the **Clients** tab.
4. **Retire delivery row**, in the **Handover** tab.
5. Who can see what, until and after the switch-over day.

You also hold every part of the CRM, so the other guides apply to you too: [full-crm-users.md](full-crm-users.md) and
[assigning-project-managers.md](assigning-project-managers.md).

A few words used in this guide:

- **Odoo**: the system where the team's projects and tasks live.
- **The operator**: the person who looks after the system behind the dashboard. Some switches are not on any screen.
  Only the operator can change them.
- **Odoo writes**: whether the CRM may create clients and projects in Odoo. The operator turns them on or off.
- **LE**: the Egyptian pound. Some screens call it **EGP**.

## Before you start: choose the company

You work in both companies. The CRM always works in the company chosen with the company buttons at the top of the
page. Choose the company first, then open **CRM**. To see the other company's clients, press its button. The
settings in **Settings → CRM** are the same for both companies.

## 1. Settings → CRM

Open **Settings** and scroll to the card titled **CRM**, just below **Services & checklists**. It has three parts.

### The exchange rate (AED to EGP rate)

The CRM uses this rate for one thing: adding AED amounts into LE totals, wherever the CRM shows a total (for example
the Pipeline, Clients, Today and Reports). It is never fetched from anywhere. Only you set it.

1. Under **EGP per 1 AED**, type the rate, for example 13.45. Up to 4 decimal places.
2. Under **Rate date**, choose the date of that rate. It cannot be in the future.
3. Press **Save rate**. You see "Saved.", and the line above shows "Current: [rate] EGP per AED (rate of [date])".

To remove the rate, press **Clear rate**. The line then says "No rate set. AED amounts are shown separately.", and
every total shows AED on its own instead of adding it in.

Good to know:

- Reports convert AED at the rate currently saved here, for every period, including past months. The **Rate date**
  does not change this.
- The **Dubai clients** section of Reports is never converted. It stays in AED, with any LE part shown beside it.

### Services in the CRM

This lists every service from **Services & checklists**. A service can be sold in the CRM only when it has **both** a
**Family** and a **Suggested type**, and is not archived. Each row says **offered in the CRM** or **not offered in the
CRM**.

1. Find the service.
2. Choose its **Family**: Tax, Bookkeeping, Payroll, Audit, Corporate or Other. Staff filter and group deals by family.
3. Choose its **Suggested type**: **Recurring** or **One-time**. This is only the starting choice when staff add the
   service to a lead. They can still change it for each deal.
4. Press **Save** on that row. You see "Saved.", and the row says **offered in the CRM**.

If a service is missing a family or a type, staff cannot pick it. When no service is ready at all, they see: "No
service is set up for the CRM yet. The Administrator sets each service's family and type in Settings."

A new service you create in **Services & checklists** appears in this list straight away.

### Renewals

These settings apply to recurring engagements.

| Box | What it does | Allowed | Default |
|---|---|---|---|
| **Fee floor (%)** | A renewal rise below this is a real-terms cut. Staff must then write a note. | 0 to 100 | 12 |
| **Suggested uplift (%)** | The next term's proposed fee starts at the last fee plus this much, rounded up. Staff can change it. | 0 to 100 | 15 |
| **Default notice (days)** | The notice period a new recurring engagement starts with. | 1 to 365 | 60 |

The rounding: a proposed fee of 10,000 or more is rounded up to the next 500, and one of 1,000 or more to the next 50.

1. Type whole numbers in the three boxes. The default is shown beside each one.
2. Press **Save renewal settings**. You see "Renewal settings saved." and "Saved [date and time]."

Until you save, the card says "Not set: the defaults apply."

Good to know:

- Engagements already signed keep their own notice period. A new default applies only to new ones.
- Changing the fee floor never changes past figures. Reports judge each renewal by the floor in force when its fee was
  reviewed.
- "Each renewal setting must be a whole number within its range." One box is empty or out of range. Fix it and save
  again.

## 2. Services & checklists

The **Services & checklists** card, just above **CRM** in **Settings**, holds the checklist of every service. When a
handover finishes, the project is created for the team with that service's stages and tasks.

- **New service:** under **New template**, type the **Service name**, a stage name, and its tasks. For each task,
  choose what the client must send: **Message**, **Document**, or **Message or document**. Use **+ Add task** and
  **+ Add stage** as needed. Press **Create service**. Then give it a family and a type in **Settings → CRM** so it can
  be sold.
- **Change a checklist:** press **Edit** on the service, make the changes, and press **Save changes**. New projects
  for that service are built from it, so change it with care.
- **Archive:** press **Archive**. The service can no longer be sold in the CRM. A handover of that service that has
  not made anything yet stops with "The template for [service] is archived. Restore it in Settings before handing this
  over." To bring it back, open **Archived** and press **Restore**.
- **Delete:** a service that the CRM has used cannot be deleted. You see "This service is used by CRM opportunities.
  Archive it instead." Built-in services have no **Delete** button.

A service with no tasks cannot be handed over. The handover stops with "No usable project template exists for
[service]…". Add at least one stage with tasks, then ask for the handover to be started again.

## 3. Leave out of figures

Use this for a client that should not count in the firm's figures, for example a test client.

1. Open **CRM**, then the **Clients** tab.
2. On the client's row, press **Leave out of figures**.
3. You see "Client updated." The row now shows the tag **Left out of figures**, and the button says **Count in
   figures**.

What changes:

- **Today** and **Reports** no longer count this client, or any of its deals and engagements. That includes the
  **Dubai clients** section.
- Every figure in Reports explains it: "Clients marked "Leave out of figures", and their deals, are not counted."

What does not change:

- The client, its deals and its engagements stay where they are, in **Pipeline**, **Clients**, **Engagements**,
  **Renewals** and **Handover**.
- The Pipeline, Renewals, Engagements and Clients totals still include them. These are the Pipeline totals, the four
  figures at the top of **Renewals**, **Unsigned exposure** in **Engagements**, and the client's **Recurring value** in
  **Clients**.
- Handovers and projects carry on as usual.

To count the client again, press **Count in figures**.

Only you see these buttons. Other CRM users see the **Left out of figures** tag.

## 4. Retire delivery row

A **delivery row** is the CRM's record that feeds work into a handed-over project, for example each new month's tasks
and closings. If that project was deleted or archived in Odoo on purpose, the row is left pointing at nothing. Retiring
it tells the CRM to stop.

When to use it: only when the project is gone or archived and should stay that way. If the project was archived by
mistake, restore it in Odoo instead.

You may be warned first. A row in **Handed over** can show "The Odoo project for this delivery no longer exists. Nothing
was done." or "The Odoo project for this delivery is archived. Nothing was done."

1. Open **CRM**, then the **Handover** tab.
2. In **Handed over**, find the client and service. Press **Show all** if it is older than 14 days.
3. Press **Retire delivery row**.
4. Under **Reason**, write why, in up to 200 characters.
5. Press **Retire delivery row**. You see **Delivery row retired**, and the row shows the same tag.

What retiring does:

- The CRM stops adding tasks or closings for that delivery.
- Nothing is deleted. The engagement, the client and anything left in Odoo stay as they are.
- A new engagement for the same client and service can then be handed over again.
- There is no button to undo it.

The button shows on every handed-over row that has a project. But the CRM retires a row only when that project is gone
or archived. It checks Odoo first, and it works whether or not Odoo writes are on. If it refuses, nothing changes:

- "The Odoo project for this delivery still exists and is not archived, so the delivery row was not retired." The
  project is still there. Nothing to do.
- "Odoo could not be reached to check this delivery's project. Nothing was changed; try again."
- "This delivery row is being worked on by another run. Try again in a few minutes."
- "This delivery row is already retired. Nothing was changed."
- "This delivery row does not belong to the CRM, so it cannot be retired here. Nothing was changed." Send the message
  to the operator.
- "This delivery row is not the finished handover of its CRM engagement, so it cannot be retired. Nothing was
  changed." Send the message to the operator.

The **Handed over** list shows engagements that are still **Unsigned** or **Active**. A delivery whose engagement has
ended does not appear there.

## 5. Who can see what

### Until the switch-over day

- The new CRM is open to **you only**. It is not in anyone else's menu, and the page does not open for them.
- Staff keep the old CRM screen until then.
- **No CRM notices are sent** to anyone: not to Client Handlers, not about clients waiting for handover, not to
  Project Managers.
- A handover you start is still real: while Odoo writes are on, it creates the project for the team in Odoo. Only the
  notice to the Project Manager is held back.
- If you enter a test client, mark it **Leave out of figures** so it does not count in Today and Reports.

### From the switch-over day

The old CRM screen is retired, and the new CRM opens to every CRM position. These are the positions' usual settings,
the same at Kozman and at Benchmark:

| Position | What they see and do |
|---|---|
| Head of Partnerships & Operations, Business Operations Executive | The full CRM, plus **Handover** and **Workload**: they choose Project Managers and start handovers. |
| Sr. Executive - Strategic Partnerships & Executive Office, Brand & Partnerships Executive | The full CRM: **Today**, **Pipeline**, **Renewals**, **Engagements**, **Clients** and **Reports**, with **Start work** and **Mark signed**. |
| Managing Partner | The full CRM, without **Handover** and **Workload**. |
| Project Managers: Tax Supervisor and Tax Manager (Kozman), Sr. Accountant - Team Leader (Benchmark) | No CRM screen. They receive the project and its tasks in **Projects**, and a notice. See [project-managers.md](project-managers.md). |
| You, the Administrator | Everything, in both companies, plus **Settings**. |

CRM notices start on the switch-over day.

### What a position actually holds

The table shows the usual settings. What each position really holds is what is ticked for it in **Settings → Roles &
Positions**. Open the position and look under **CRM**. There are six switches:

- **Use the CRM pipeline and client search**
- **Use the full CRM**
- **Start work on a won deal before it is signed**
- **Mark a won deal signed**
- **See the handover queue and Workload**
- **Assign a Project Manager and create the project**

**CRM** opens for a position that holds either the pipeline or the handover queue. The screen reminds you: "This
position's CRM access is exactly what is ticked here; unticking removes it from everyone in this position."

### The two switches you do not set

Two things are not in any screen. The operator sets them:

- **Opening the CRM to everyone.** This is the switch-over itself.
- **Odoo writes.** While they are off, handovers save the choices but create no project, and the **Handover** tab says
  "Odoo writes are off…". Opening the CRM does not turn them on. They are a separate switch.

## When the Handover tab needs you

Assigners are told to ask you about these. Most are fixed outside the CRM.

| They report | What to check |
|---|---|
| A person shows **Not linked**, **Two Odoo users share this login** or **Odoo user not in this company** | That person's user in Odoo. It must sign in with the person's email address, and no other Odoo user may sign in with that address. Your company must be added to it. |
| A person shows **No email on the account** | Their account in **Org & Teams**: press **Edit** and add the email. |
| Someone who should be a Project Manager is missing from **Workload** | Their position and company in **Org & Teams**. Only Tax Supervisors and Tax Managers (Kozman) and Sr. Accountant - Team Leaders (Benchmark) are listed, and only active accounts. |
| "No usable project template exists for [service]" | The service's checklist in **Services & checklists**: add stages and tasks. |
| "The template for [service] is archived" | **Services & checklists → Archived → Restore**. |
| "This client already has a delivery project for this service", or "This client already has a delivery row for this service that is not completed" | Whether this service already runs for this client, perhaps set up before the CRM. If it does, no handover is needed. If it is an earlier CRM handover whose project is gone or archived, retire that delivery row (section 4). |
| An Odoo client or project that is archived, in the wrong company, or found twice | Tidy it in Odoo, then ask for **Retry**. |
| Any message ending "An administrator must check…", or "Project creation is paused" | These cannot be fixed from a screen. Send the full message, the client and the service to the operator. |
