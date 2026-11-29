# The new CRM: assigning Project Managers

This guide is for the two positions that choose Project Managers, at Kozman and at Benchmark: the **Head of
Partnerships & Operations** and the **Business Operations Executive**. It covers the **Handover** and **Workload**
tabs. You will learn:

- how work reaches the handover queue;
- how to assign a Project Manager and start the handover;
- what each outcome means;
- what to do when a handover stops.

The rest of the CRM (clients, the Pipeline, Engagements, Today, Renewals, Reports) is in the guide for full CRM users,
[full-crm-users.md](full-crm-users.md).

## Before you start

- Open **CRM** from the menu, then the **Handover** tab or the **Workload** tab.
- Only your two positions (and the Administrator) see these two tabs.
- You see only your own company's clients and people.
- Each tab has a **Refresh** button. Press it if the screen looks out of date.
- **Odoo** is the system where the team's projects and tasks live. The Handover tab uses that name, so you will see it
  in buttons and messages. When a handover finishes, the project is created there for the team.
- A **delivery row** is the CRM's own record of a handed-over service. It feeds work into the project, for example
  each new month's tasks. Some messages name it.
- **The operator** is the person who looks after the system behind the dashboard. Some switches are not on any
  screen, and only the operator can change them. The Administrator passes your requests on.

## 1. How work reaches the queue

A client joins the handover queue when someone in the CRM:

- presses **Start work** on a Won deal. You see "work started" on the row. Work may start before the deal is signed.
- presses **Mark signed** on a Won deal. You see "signed" on the row.
- presses **Mark renewed** on a recurring term whose earlier handover never made a project. You see "renewed" on the
  row. A renewed term whose project already exists does not come back: the same project carries on.

If work started first and the deal is signed later, the row stays the same. No second row is added.

When a client joins the queue, you get a notice: "[client] is waiting for handover: [service]." Open it to go to the
CRM. The person who pressed the button does not get the notice.

A row leaves the queue when:

- its handover is done. It moves to **Handed over**.
- the engagement ends: it is completed, cancelled or lapses.
- the term is renewed. If nothing was made for the old term, a new row with "renewed" takes its place.

## 2. Read the queue

Open the **Handover** tab. The top part is the **Handover queue**. If it is empty you see "Nothing is waiting for
handover."

Rows are grouped by client. Next to the client's name you may see:

- **Dubai**: a Dubai-based client.
- **Linked to Odoo** or **Not linked**: whether the CRM already knows this client in Odoo.

Each row is one service for that client. It shows:

- the **service**, with its family under it (for example Tax or Bookkeeping);
- the **type** (**Recurring** or **One-time**) and the term, for example "ends 2027-08-31" or "to 2026-11-30";
- the engagement: **Unsigned** or **Active**;
- where the handover is (see section 6), the date it joined the queue, and why ("work started", "signed" or
  "renewed");
- a button, when there is something for you to do: **Assign Project Manager**, **Start handover** or **Retry**;
- under it, what the last try left. This is a message, and facts such as:
  - "Step: Project", "Project #[number]" and "Tasks [n] of [m]";
  - "Retry is safe";
  - "Project Manager: [name]" and "[n] attempts, last [date and time]".

## 3. Check Workload

Open the **Workload** tab before you choose. It lists everyone in your company who can be a Project Manager: the Tax
Supervisors and Tax Managers at Kozman, and the Sr. Accountant - Team Leaders at Benchmark.

For each **Person** it shows counts from Odoo, in your company only:

| Column | What it counts |
|---|---|
| **Open tasks** | Tasks given to this person that are not finished. |
| **Due by month end** | Open tasks due between today and the end of this month. |
| **Overdue** | Open tasks whose deadline has passed. |
| **Projects owned** | Projects this person runs as Project Manager. |

"at least [n]" means there were too many tasks to count them all. The real number may be higher.

Sometimes a person shows a reason instead of numbers. You can still see them, but a handover to them will stop until
it is fixed. Ask the Administrator to fix it, or choose someone else.

| You see | What it means |
|---|---|
| **Not linked** | Odoo has no user for this person's email address. |
| **Two Odoo users share this login** | Two Odoo users sign in with the same email address, so the CRM cannot tell which is this person. |
| **No email on the account** | This person's account has no email address. |
| **Could not check Odoo** | Odoo could not be reached. Press **Refresh** later. |

A tag **Odoo user not in this company** next to a name means that person's Odoo user is not set up for your company.
The counts still show, but a handover to them will stop. Ask the Administrator to fix it, or choose someone else.

Other messages on this tab:

- "No Project Manager positions in this company." Nobody in your company holds a Project Manager position. Ask the
  Administrator.
- "Odoo could not be reached. Open task counts are unknown." Try again later.
- "The Odoo integration user cannot see this company. Open task counts are unknown." The dashboard signs in to Odoo
  with its own user, and that user cannot see your company. Ask the Administrator.

## 4. Assign a Project Manager and start the handover

1. Open the **Handover** tab and find the client and the service.
2. Press **Assign Project Manager**. (If a Project Manager was already saved for this row, the button says **Start
   handover**. It opens the same panel.) A panel opens under the row.
3. Under **Project Manager**, open the list and choose a person. The list is the same people as on **Workload**. A
   note after a name, such as "· Not linked", means the handover will stop for that person. Choose someone without a
   note if you can.
4. Under **Odoo client**, make sure the CRM knows which client this is in Odoo (see section 5). If it says "Linked to
   Odoo contact #[number]", there is nothing to do.
5. Press **Start handover**. (If Odoo writes are off, the button says **Save**. See section 7.) The button stays
   greyed out until you have chosen both the Project Manager and the client.
6. You see "Handover started. The row shows the outcome when it finishes." The row now says **In progress**.
7. Wait. You do not need to stay on the page or press anything. When it finishes, the row moves down to **Handed
   over** and says **Project created**.

Press **Cancel** to close the panel without doing anything.

Instead of "Handover started…", you may see one of these notices at the top of the tab:

- "The handover did not go ahead. The reason is shown on its row." The CRM refused the handover before it started.
  Read the message on the row (section 8).
- "This handover was already done." Someone finished it before you. Look for it under **Handed over**.

## 5. Choose the client in Odoo

You do this only when the client shows **Not linked**. The panel searches Odoo for the client's name on its own.

1. Read the list. Each match says **Existing client in Odoo** (the same name) or **Similar client in Odoo** (a close
   name). An archived one says **Archived**.
2. If one of them is this client, press **Use this Odoo client** next to it. You see "Will link to [name]".
3. If none is this client, press **Create in Odoo**. The client is then created in Odoo during the handover.
4. If similar names were found and you chose **Create in Odoo**, tick **None of these is this client**. You cannot
   start until you do.
5. To look for a different spelling, type it in the search box and press **Search Odoo**.

Things you may see:

- "This client already exists in Odoo. Link it, or restore it or set its company in Odoo, instead of creating a second
  one." **Create in Odoo** is switched off because Odoo already has this exact name. Use that client. If it cannot be
  used, ask the Administrator.
- **Already linked to a CRM client** or **Cannot be linked** next to a match: you cannot use that one.
- "More clients match than can be shown. Type more of the name." Type a longer name and press **Search Odoo**.
- "No client company in Odoo matches this name." Press **Create in Odoo**, or search again.
- "Odoo could not be checked right now." Try again later.

Once a client is linked, every later handover for that client uses the same Odoo client. You will not be asked again.

## 6. What the states mean

The row shows one of these:

| State | What it means | What you do |
|---|---|---|
| **Waiting for a Project Manager** | Nobody has started this handover yet. | Press **Assign Project Manager** (or **Start handover** if a Project Manager is saved). |
| **In progress** | The project is being created for the team right now. | Wait. The page checks by itself. |
| **Project created** | Done. The project and its tasks were created, and the Project Manager got a notice. | Nothing. |
| **Project already existed** | Done. An earlier try had already made the project. This try checked it and finished its tasks. Nothing was made twice. | Nothing. |
| **Refused** | The handover stopped before anything was made. | Read the message and fix the cause (section 8). Then press the row's button again (**Assign Project Manager** or **Start handover**). |
| **Failed** | The handover stopped partway, or Odoo could not be reached. | Read the message. If it names something to fix, get it fixed first (section 8). Then press **Retry**. |
| **Interrupted** | The try stopped without saying how it ended, for example because the system restarted. | Press **Retry**. |

A handover can take several minutes. If it is still running after ten minutes, the row says "Still running — this can
take several minutes; the page keeps checking." That is normal for a service with many tasks. Wait.

**Retry is safe.** Before it creates anything, a retry looks for what the earlier try already made, so nothing is made
twice.

## 7. When Odoo writes are off

The operator decides when the CRM may create projects in Odoo. While that is off, you see this banner:

"Odoo writes are off. You can choose the Project Manager and the Odoo client now; they are saved. Once the operator
turns Odoo writes on, open the row and press Start handover."

What you can do meanwhile:

1. Press **Assign Project Manager** and make your choices as usual.
2. Press **Save**. You see "Saved. Start the handover once Odoo writes are on."
3. The row shows **Waiting for the Odoo switch**.
4. Once Odoo writes are on, press **Start handover** on the row, then **Start handover** in the panel.

Nothing starts by itself. Someone must press **Start handover**.

While Odoo writes are off, a **Failed** or **Interrupted** row shows no **Retry** button. Wait until they are on again.

## 8. When a handover stops

Read the message on the row. The table gives the most common ones. "Start again" means: press the row's button
(**Assign Project Manager**, **Start handover** or **Retry**, whichever it shows), check the panel, and press **Start
handover** or **Retry** in it.

| Message starts with | What it means | What you do |
|---|---|---|
| "No usable project template exists for [service]" | The service has no checklist of tasks yet. | Ask the Administrator to add its stages and tasks. Then start again. |
| "The template for [service] is archived" | The service was archived. | Ask the Administrator to restore it. Then start again. |
| "The term cannot be handed over" | The dates of the term are missing or wrong. | Open **Engagements**, press **Edit** on that row, fix the dates, press **Save**. Then start again. |
| "That person cannot be a Project Manager in this company" | You chose someone who is not in the Project Manager list. | Start again and choose someone from the list. |
| "The Project Manager has no Odoo user whose login is their email address" | Odoo has no user for that person, or two share the login. | Ask the Administrator to fix it, or choose someone else. |
| "The Project Manager's Odoo user does not belong to this company in Odoo" | That person's Odoo user is not set up for your company. | Ask the Administrator to fix it, or choose someone else. |
| "The Odoo integration user cannot see this company" | The dashboard signs in to Odoo with its own user, and that user cannot see your company. | Ask the Administrator. |
| "Odoo could not be reached" | Odoo was down or slow. | Press **Retry** later. |
| "This client already has a delivery project for this service", or "This client already has a delivery row for this service that is not completed" | This service is already running for this client, so no second project was made. | Do not start it again. Ask the Administrator. |
| "Odoo has clients with similar names" | The CRM found close names and you had not confirmed. | Open the panel, check the names. If none is this client, tick **None of these is this client** and start again. If one is, press **Use this Odoo client** on it and start again. |
| "This client already exists in Odoo" | Odoo already has this client. | Open the panel and press **Use this Odoo client** on it, then start again. If it says **Cannot be linked**, ask the Administrator. |
| "That Odoo contact is a person, not a company" | You linked a person. | Link the client company instead. |
| "That Odoo client is archived" or "That Odoo client belongs to another company, or to none" | That client cannot be used as it is. | Ask the Administrator. |
| "Two Odoo clients carry this client's CRM marker", "Two Odoo projects carry this handover's marker" or "The Odoo project made for this handover is archived" | Something in Odoo must be tidied first. A marker is a short tag the CRM puts on what it makes in Odoo, so that it can find it again. | Ask the Administrator. When it is fixed, press **Retry**. |
| "The Odoo project already made for this handover belongs to [name]" | An earlier try made the project for another Project Manager. | Start the handover again with [name] as Project Manager, as the message says. |
| "The project exists but its tasks are incomplete" | Some tasks were not made. | Press **Retry**. It adds the missing ones. |
| "The handover stopped at the [step] step" | Something did not complete. | Press **Retry**. |
| "The delivery row is busy with another run" | The monthly work for this service is running at the same moment. | Wait a few minutes, then press **Retry**. |
| "The engagement is no longer unsigned or active" | The engagement was completed, cancelled or lapsed. | Nothing. It will not be handed over. |
| any message ending "An administrator must check…" | Something needs the Administrator. | Do not retry. Ask the Administrator. |
| A message that Odoo may not be written to right now, or "Project creation is paused" | Project creation is blocked for everyone at the moment. | Ask the Administrator. |

You may also see "Not auto-assigned (their Odoo user is not in this company): …". The project was made, but some tasks
could not go to the people in the Project Manager's usual team. The list after it shows Odoo user numbers, such as
"#12", not names. Those tasks arrive without a person. The Project Manager assigns them.

### Messages in the panel

These appear in the panel itself, and nothing was changed:

- "A handover attempt for this engagement is running. Wait for its outcome." Someone already started it.
- "Another engagement of this client is setting up its Odoo client right now. Try again when it finishes."
- "Someone else changed this record. Reload and try again." Press **Refresh**, then try again.
- "The project already exists, so its Project Manager cannot change here." Once the project exists, its Project
  Manager is fixed. The list is greyed out and says "The project exists in Odoo, so its Project Manager is fixed."
- "Odoo writes are off, so this handover cannot run now. Nothing was changed." See section 7.
- "The handover could not be sent. Try again."

### Other things to know

- Once a handover has started or made a project, the deal can no longer be marked lost.
- While a handover runs, and once it has made anything, the term of the engagement can no longer be changed.

## 9. Handed over

Below the queue is **Handed over**. It lists what was handed over in the last 14 days. Press **Show all** to see
everything. Each row shows the client, the service, the term, **Project created** or **Project already existed**, the
project number, the Project Manager and when it finished.

A row here may say "The Odoo project for this delivery no longer exists. Nothing was done." or "The Odoo project for
this delivery is archived. Nothing was done." Tell the Administrator. Only the Administrator can deal with it. A row the
Administrator has dealt with shows **Delivery row retired**.

## 10. What the Project Manager gets

When the handover finishes:

- The project is created for the team. It is named "[client] — [service]", and the Project Manager runs it.
- It holds the service's tasks. A recurring service has a set of tasks for each month.
- The Project Manager gets a notice: "You are the Project Manager for [client]: [service] (Odoo project #[number])."
  It opens **Projects**.

The guide for Project Managers is [project-managers.md](project-managers.md).

## Who to ask

- The Administrator: anything about a person's Odoo user, a service's tasks, an archived service or client, or any
  message that says an administrator must check something.
- The operator: turning Odoo writes on or off. The Administrator can pass this on.
- How the rest of the CRM works: [full-crm-users.md](full-crm-users.md).
