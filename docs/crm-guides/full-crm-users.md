# The new CRM: guide for full CRM users

This guide is for the positions that hold the full CRM, at Kozman and at Benchmark:

- the Managing Partner;
- the Head of Partnerships & Operations;
- the Sr. Executive - Strategic Partnerships & Executive Office;
- the Brand & Partnerships Executive;
- the Business Operations Executive.

It follows the order in which you meet each screen: clients, leads, the Pipeline, Won, Start work, Sign, then the
Engagements, Today, Renewals and Reports tabs.

The Head of Partnerships & Operations and the Business Operations Executive also see the **Handover** and **Workload**
tabs. Those two tabs are not covered here.

## Before you start

- Open **CRM** from the menu. The first time, it opens on the **Pipeline** tab. After that it reopens on the tab
  you last used, until you reload the page or sign in again.
- The tabs along the top are **Today**, **Pipeline**, **Renewals**, **Engagements**, **Clients** and **Reports**.
- You see only your own company's clients and deals.
- Every tab has a **Refresh** button. Press it if the screen looks out of date.
- Money is in **LE** or **AED**. Type whole numbers only, without VAT. You can type "12,000" or "12000".
- Totals count recurring fees per year: a monthly fee counts 12 times, a quarterly fee 4 times. One-time work counts
  once, at its total.
- AED amounts are added into LE totals at the rate the Administrator sets. The total then says, for example, "includes
  AED 5,000 at 13.45 EGP per AED (rate of 2026-09-01)". If no rate is set, you see "No AED rate is set, so AED is shown
  separately."

A few words used on the screens:

- **LE**: the Egyptian pound. Some screens call it **EGP**, for example "13.45 EGP per AED". LE and EGP are the same
  money.
- **Odoo**: the system where the team's projects and tasks live. A client in the CRM can be linked to its record
  there.
- **Opportunity**: one service for one client that you are trying to sell. A lead with three services makes three
  opportunities.
- **Engagement**: what was actually agreed. One record per service, per client, per term.
- **Recurring**: work that repeats over a term of months. **One-time**: a piece of work with an end date.
- **Client Handler**: the person who looks after the client in the CRM.
- **Handover queue**: the list of new work that is waiting for a Project Manager. Two positions look after it: the
  Head of Partnerships & Operations and the Business Operations Executive.
- **Expansion**: new work from a client that already has work with us. It is not a renewal and not a reactivation.
- **Reactivation**: a client coming back. An earlier retainer had lapsed, and nothing was running for the client, when
  the deal was added.

## 1. Clients

Open the **Clients** tab. It has one row per client. The columns are **Client**, **Status**, **Client Handler**,
**Running now**, **Recurring value**, **Services** and **Odoo**. The **Odoo** column shows whether the client is linked
to its record in Odoo.

### Add a client

1. Press **New client**.
2. Type the name in **Client name**. While you type, the CRM looks for the client ("Checking for existing
   clients…"). Search before creating: this stops duplicates.
3. Read what it finds:
   - **Already in the CRM** or **Similar client in the CRM**: the client may already be here. Check before you go on.
   - **Existing client in Odoo** or **Similar client in Odoo**: if it is the same client, press **Use this Odoo
     client**. The form then shows "Linked to Odoo" with its name.
4. Choose the **Client Handler**. The Client Handler gets a notice: "You are the Client Handler for [client]." You do
   not get this notice if you choose yourself.
5. Tick **Dubai-based client** if the client is in Dubai. Its fees then start in AED. You can still change them.
6. Press **Create client**. You see "Client created."

If the CRM stops you:

- "This client already exists in the CRM." Use the client that is already there.
- "A similar client already exists. Check it, or confirm to create anyway." Check the names listed. If none of them is
  this client, press **Create anyway**.
- "This client already exists in Odoo. Link it instead of creating a new one." Press **Use this Odoo client** next to
  it, then **Create client**.

### Change or archive a client

- Press **Edit** on the row to change the name, the **Dubai** tick or the Client Handler. Press **Save**. If you choose
  a new Client Handler, that person gets a notice. You do not get this notice if you choose yourself.
- Press **Archive** to hide a client you no longer work with. Tick **Show archived** to see archived clients. Press
  **Restore** to bring one back. You cannot add a lead for an archived client until you restore it.
- An archived client's deals and engagements are hidden too. On the **Pipeline** and **Engagements** tabs, tick
  **Show archived** to see them; each is marked **Archived**. The **Renewals** tab still shows every active recurring term.

### What the Status means

The CRM sets the status from the client's engagements. You do not set it yourself.

| Status | Meaning |
|---|---|
| Prospect | Nothing agreed yet. |
| Unsigned work | Work has started on something that is not signed. |
| Renewal overdue | A recurring term has ended and was not renewed. |
| Renewal due | A recurring term is inside its notice window. |
| Retained | Recurring work is signed and running. |
| Project client | One-time work, running or finished, and no recurring work running. |
| Churned | A retainer lapsed, and there is no other work. |

If a client has a tag **Left out of figures**, the Administrator has taken it out of the Today and Reports figures (see
section 10).

## 2. Add a lead

1. Open the **Pipeline** tab and press **New lead**.
2. Under **Client**, start typing the client's name and pick it from the list. If you see "No client with that name
   yet.", press **Create a new client**. The client form from section 1 opens right there. Once you create the client,
   it is picked for you.
3. Under **Services**, press each service you are selling. They are grouped by family (Tax, Bookkeeping, Payroll, Audit,
   Corporate, Other). You see only the services the Administrator has set up for the CRM.
4. Each service you picked gets its own line, under its name. The boxes on the line have no titles. Fill them in:
   - the first box: **Recurring** or **One-time**;
   - the second box: **Per year**, **Per month** or **Per quarter** for recurring work, or **Total** for one-time work;
   - the amount box, which says **Expected revenue** until you type: the fee, as a whole number;
   - the currency box: **LE** or **AED**.

   Press the small cross at the end of the line to remove a service you picked by mistake.
5. Choose the **Source**: Referral, Existing client, Inbound or Outbound.
6. Leave **Stage** alone: it is set automatically. A new client starts at **New**. A client that already has work with
   us starts at **Assessment**, and its card shows the tag **Existing**.
7. Press **Create lead**. You see, for example, "3 opportunities created." Each service becomes its own card on the
   board.

The client's Client Handler gets a notice: "New opportunity for [client]: [number] services." You do not get this notice
if you are the Client Handler yourself.

If the CRM stops you:

- "[service]: This client already has an open opportunity for that service." The message starts with the name of the
  service. Find the card for that service that is already on the board, and remove the service from the lead.
- "No service is set up for the CRM yet." or a service is missing: ask the Administrator.

## 3. The Pipeline board

The board has four columns: **New**, **Assessment**, **Proposition** and **Won**. Each column shows how many deals it
holds and their total. **Open pipeline** at the top is the total of every deal on the board. The line under each
column says when a deal belongs there:

| Column | When a deal belongs here |
|---|---|
| New | Enquiry logged, source captured |
| Assessment | Scope reviewed: you know the fee |
| Proposition | Engagement letter sent |
| Won | They said yes. Work may start; nothing is billable. |

Each card shows:

- the client, the service and its family;
- **Recurring** or **One-time**, the fee and its basis;
- how many days it has been in its column, for example "9d".

When a card has not moved for more than 14 days, the count turns red with a warning sign. Point at it to see "Stalled
over 14 days".

To find cards, press a family button (**All**, **Tax**, and so on) or type in **Search client or service…**.

### Move a card

1. On the card, open **Move to…**.
2. Choose the column. You see "Opportunity moved."

You can move a card forward or back, except out of **Won**. Choosing **Won** opens the Won form (section 4).

### Change a card

1. Press the pencil button on the card.
2. Change what you need. The boxes are in the same order as on a new lead, and have no titles: Recurring or One-time,
   the basis, the fee, the currency, and last the source. On a won card you can also change the term.
3. Press **Save**.

Once work has started on a deal, the pencil disappears. Change the fee in the **Engagements** tab instead (section 7).

### Mark a deal lost

1. Press **Lost** on the card.
2. Choose the **Reason**: Price, Went elsewhere, No longer needed, Went quiet or Other.
3. Add a **Note**. A note is required for Other.
4. Press **Mark lost**. You see "Opportunity marked lost." The card leaves the board.

If work has already started, the form warns you: "Work has started: marking this lost cancels the unsigned
engagement." A signed deal cannot be marked lost. A deal whose handover has started cannot be marked lost either.

### Bring a lost deal back

1. Tick **Show lost**. The **Lost opportunities** list opens under the board.
2. Press **Reopen** on the deal.
3. Answer "Why is it being reopened?". The answer is required.
4. Press **Reopen**. You see "Opportunity reopened." The card goes back to the column it was in.

## 4. Won

When the client says yes:

1. Open **Move to…** on the card and choose **Won**. The form "Won: record the term" opens.
2. Fill in the term:
   - For recurring work: the **First month** and the number of **Months**, from 1 to 120 (it starts at 12). The term
     runs from the first day of the first month to the last day of the final month.
   - For one-time work: the **Agreed end date**.
3. Press **Mark won**. The card moves to **Won** and shows its term, for example "From 2026-10, 12 months" or
   "Ends 2026-12-31".

A won deal cannot move back to an earlier column. If the deal falls through, mark it lost.

Won is not billable. Nothing is billable until the deal is signed (section 6).

## 5. Start work

Use **Start work** when the client wants work to begin before the engagement letter is signed.

1. On the won card, press **Start work**. There is no form.
2. You see "Work started. The client is in the handover queue." The card now shows the tag **Work started**.

What happens next:

- The deal appears in the **Engagements** tab as **Unsigned**, with the number of days since work started.
- It counts in **Unsigned exposure**, and on **Today** under "Engagements with work started but unsigned".
- The client joins the handover queue. The Head of Partnerships & Operations and the Business Operations Executive get
  a notice. It says "[client] is waiting for handover: [service]." They choose the Project Manager, and the project is
  created for the team. You do not need to do anything for this.
- Get the letter signed, then press **Mark signed** (section 6).

## 6. Sign

Press **Mark signed** when the engagement letter is signed. You find it on the won card in the Pipeline, and on the
**Unsigned** row in the **Engagements** tab. Both open the same form.

1. Press **Mark signed**. The form "Mark signed: the deal becomes billable" opens.
2. Tick **Deposit received** if the client has paid a deposit. It is recorded, not required. You can tick it later
   under **Edit** in the Engagements tab.
3. For recurring work only: fill in **Notice (days)**, from 1 to 365. This is how many days before the term ends the
   renewal comes up. Leave it empty to use the standard notice the Administrator has set.
4. Press **Confirm signed**. You see "Signed. The client is in the handover queue."

What happens next:

- The card leaves the Pipeline board. The deal is now an **Active** engagement in the **Engagements** tab.
- If you did not press Start work first, the client joins the handover queue now, and the same notice goes out.
- Signing cannot be undone. The fee is fixed from now on. Later, a recurring engagement is renewed or lapses (section
  9), and a one-time engagement is marked complete (section 7).

## 7. The Engagements tab

This tab lists what was actually agreed, one row per service, per client, per term. At the top, **Unsigned exposure**
shows the total and number of engagements where work has started with nothing signed.

The columns are **Client**, **Service**, **Type**, **Term**, **Value** and **State**. For recurring work the value is per
year ("/yr"). The **State** shows one of:

- **Unsigned · 12d**: work started 12 days ago and nothing is signed.
- **Active**: signed and running.
- **Renewal due**: a recurring term is inside its notice window.
- **Term expired**: a recurring term has ended and was not renewed.
- **Completed**, **Lapsed** or **Renewed**: finished.
- **Cancelled**: shown only when you tick **Show cancelled**.
- An archived client's engagements are shown only when you tick **Show archived**.

Under the state you may see **Finished, no follow-up yet** (see "Follow up" below).

The buttons on a row:

### Mark signed

On an **Unsigned** row. The same form as in section 6.

### Edit

On an unsigned or active row.

1. Press **Edit**.
2. Change what you need:
   - **Deposit received**.
   - **Notice (days)**, for recurring work.
   - The term (**First month** and **Months**, or **Agreed end date**). These fields show until a handover is running
     or has made anything in Odoo.
   - The basis, the fee and the currency (three boxes without titles). You can change them only while the engagement
     is unsigned.
3. Press **Save**. You see "Engagement saved."

### Mark complete

On an active one-time engagement, when the work is finished.

1. Press **Mark complete**.
2. Press **Mark complete** again in the form to confirm. You see "Engagement completed."

Recurring work is never completed. It runs to the end of its term, then it is renewed or lapses (section 9).

Mark complete is refused while the handover of this engagement is being worked on:

- "A handover attempt for this engagement is running. Wait for its outcome." Wait, then press **Refresh** and try again.
- "The handover started but did not finish. Retry the handover first." Ask the Head of Partnerships & Operations or
  the Business Operations Executive to retry the handover. Then try again.

### Follow up

After a one-time engagement is completed, the row says **Finished, no follow-up yet** and shows **Follow up**. This is
a good moment to offer the client more work.

1. Press **Follow up**.
2. Choose one:
   - **Create follow-up opportunity**: choose the **Service**. Then fill in the boxes without titles, as on a new
     lead: Recurring or One-time, the basis, the fee (**Expected revenue**), the currency, and the source. The source
     starts as Existing client. Press **Create follow-up opportunity**. A new card appears in the Pipeline, in
     **Assessment**. The client's Client Handler gets the notice "New opportunity for [client]: 1 service.", unless
     that is you.
   - **No follow-up**: answer "Why no follow-up?". The answer is required. Press **No follow-up**.

Each completed engagement is followed up once. If you add a new lead for the same client after the work is completed,
the reminder goes away by itself.

## 8. Today

**Today** shows what needs attention today. It shows the situation right now, not what changed overnight.

The four figures at the top:

- **Recurring under contract**: the yearly value of the recurring work that is signed, including terms that have
  ended and are not renewed yet.
- **Unsigned exposure**: the value of the work started with nothing signed, and how many engagements that is. It is
  highlighted when it is not zero.
- **Up for renewal**: the value of the recurring terms that are in their notice window or overdue.
- **Open pipeline**: the value of the deals that are not lost and not yet signed.

Below them, five rows, each with a count and an **Open** button that takes you to the right tab:

| Row | What it means | Open takes you to |
|---|---|---|
| Terms expired with nothing signed | Working without a letter. Fix today. | Renewals |
| Renewals inside the notice window | Each needs a fee review before anything goes out. | Renewals |
| Engagements with work started but unsigned | Delivering on a Won deal with nothing signed. | Engagements |
| Deals stalled over 14 days | Mostly sitting after a verbal yes. | Pipeline |
| Finished projects with no follow-up | Best moment to sell a retainer. | Engagements |

## 9. Renewals

**Renewals** lists every signed recurring engagement that is running. It covers CRM engagements only. Retainers set up
before the CRM are not listed here.

The four figures at the top are **Overdue**, **In notice window**, **Watching** and **Value at renewal**. The rows come
in three groups:

- **Overdue**: the term has ended and nothing is decided. Deal with these first.
- **In the notice window**: the term ends soon. The window opens as many days before the term ends as the
  engagement's **Notice (days)**.
- **Watching**: the term is not near its end yet. The table shows when it **Ends** and when the **Notice opens**.

Each overdue or notice-window row shows the fee and a countdown ("12d left" or "3d overdue"). It also shows four dots
that fill up as the renewal moves on, and the name of the current step (**Due**, **Reviewed**, **Proposed** or
**Renewed**). The buttons follow those steps.

### Step 1: Review the fee

1. Press **Review fee**. The form "Review the fee: [client]" opens. It reminds you: nothing goes out until this is done.
2. Look at the **Fee history**: each term's fee, and the change from one term to the next.
3. Check the **Proposed fee for the next term**. It starts at the current fee plus the **Suggested uplift** the
   Administrator has set, rounded up (to the next 500 from 10,000, to the next 50 from 1,000). Change it if needed.
4. Read the line under it. It shows the change against the last fee and compares it with the firm's minimum increase
   (the "floor"). Below the floor it says "a real-terms cut. A note is required."
5. Add a **Note for the file**. It is required when the fee is below the floor.
6. Press **Save review**. You see "[client] reviewed at [amount]."

You can review the fee again until you mark it proposed.

### Step 2: Mark proposed

When you have sent the new fee to the client, press **Mark proposed**. There is no form. You see "Proposal of [amount]
to [client] recorded."

### Step 3: Mark renewed

When the client agrees:

1. Press **Mark renewed**. The form "Renew: [client]" shows when the next term runs and at what fee, and says this term
   is closed as renewed.
2. Press **Confirm renewed**. You see "[client] renewed at [amount], to [end date]."

The next term appears in the **Engagements** tab. If the project was already created for the team, the same project
carries on, and nothing new is made. If it was not, the next term waits in the handover queue.

### Lapsed

If the client does not renew, press **Lapsed**. It is on every row, **Watching** included, so you can end a term early.

1. Choose the **Reason**. The reasons are:
   - Fee: went to a cheaper firm
   - Took the work in-house
   - Business closed or dormant
   - Service no longer needed
   - Poor experience with us
   - Went quiet, no response
   - Other
2. Add a **Note**. It is required for Other.
3. Press **Confirm lapse**. You see "[client] lapsed."

### When the handover is not finished

**Mark renewed** and **Lapsed** are refused while the handover of this term is being worked on:

- "A handover attempt for this engagement is running. Wait for its outcome." Wait, then press **Refresh** and try again.
- "The handover started but did not finish. Retry the handover first." Ask the Head of Partnerships & Operations or
  the Business Operations Executive to retry the handover. Then try again.

## 10. Reports

**Reports** covers a rolling 12 months, shown at the top ("Rolling 12 months: [from] to [to]"). Under every figure you
can read exactly how it is worked out.

- **Where revenue came from**: signed value, split into **New clients**, **Expansion**, **Reactivation** and
  **Renewals**, with the number of deals and each part's share.
- **Opportunities lost**: money you never had, by reason.
- **Retainers lapsed**: money you had and lost, by reason. Never add this to the lost opportunities. A lost pitch means
  the pricing was off. A lapsed retainer means something went wrong with work already being done.
- **Where deals die**: how many deals reached **New**, **Assessment**, **Proposition**, **Won** and **Signed**, and what
  share of each stage reached the next one.
- Four figures: **Average uplift at renewal** (against the floor), **Renewal rate by value**, **Renewals that went
  overdue** and **Average services per client**.
- **Services per client**: how many clients have 1, 2, 3, or 4 or more services running.
- **Dubai clients**: clients tagged Dubai, as **Current** (something is running now), **Prospective** (never signed)
  and **Former** (signed before, nothing running now). These figures are in AED. Amounts billed in LE are shown beside
  them and are never converted.

AED is converted at the current rate, for every period.

**Leave out of figures.** The Administrator can mark a client **Leave out of figures** in the Clients tab, for example
a test client. That client and its deals are then not counted anywhere in **Today** or **Reports**. They still show on
the Pipeline board and in the Clients, Engagements and Renewals tabs. The other figures still count them: the Pipeline
totals, the four figures at the top of **Renewals**, **Unsigned exposure** in **Engagements**, and the client's
**Recurring value** in **Clients**.

## What only the Administrator does

Ask the Administrator for any of these:

- In **Settings → CRM**:
  - the AED to EGP rate;
  - which services are offered in the CRM. A service appears in **New lead** only once it has a family and a suggested
    type;
  - the renewal settings: the fee floor, the **Suggested uplift** and the standard notice.
- **Leave out of figures** and **Count in figures** on a client.
- **Retire delivery row** in the Handover tab.

## Messages you may see

| Message | What to do |
|---|---|
| Someone else changed this record. Reload and try again. | Press **Refresh**, then do it again. |
| That client is archived. Restore it before adding or reopening opportunities. | Restore the client in the Clients tab. |
| The amount must be a whole number from 1 to 10,000,000,000. | Type the fee again, digits only. |
| Only a won opportunity can start work or be signed. | Move the card to **Won** first. |
| This client already has a live engagement for that service. | Check the Engagements tab: the work is already there. |
| Odoo could not be checked for an existing client. Nothing was created; try again. | Wait a moment, then try again. |
| A handover attempt for this engagement is running. Wait for its outcome. | Wait, then press **Refresh**. |
| The handover started but did not finish. Retry the handover first. | Ask the Head of Partnerships & Operations or the Business Operations Executive to retry the handover. |

For anything else, ask the Administrator.
