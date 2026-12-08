# Test pack: any spreadsheet, attached in chat

Files for testing BubbleGum Analyst on data that is not real estate, on the web (paperclip or drag onto the chat)
and in Teams (attach in the bot chat). Every expected answer below was computed in code from the files.

| File | What's tricky about it |
|---|---|
| `Q4_Sales_Report.xlsx` | Title row and blank row above the header; a Total row at the bottom (must not be double-counted) |
| `Inventory.xls` | Legacy Excel 97 format; SKUs with leading zeros (00007); no dates |
| `employees.csv` | UTF-8 BOM; salaries as text ("$94,000"); accented names |
| `Budget_2026.xlsx` | Two header rows (quarters above months), merged cells |
| `Orders_and_Customers.xlsx` | Two sheets that need a join |
| `cities.ods` | OpenDocument (LibreOffice / Google Sheets download) |
| `Support_Tickets.csv` | Dates, open tickets, a Billing spike in the last week: good for watches |
| `SunsetVillas_UnitList.xlsx` | Looks like a rent roll but isn't a layout we know: loads as a table, with a note saying so |
| `MapleCourt_RentRoll_messy.xlsx` | Company banner, two blank columns on the left, renamed columns (Unit #, Mkt. Rent ($), Move-In). Same data as the clean Maple Court Nov 30 rent roll, so it replaces it with identical numbers |
| `meeting-notes.txt`, `corrupted.xlsx` | Must be refused with a clear reason |

## 1. Attach and ask (web: paperclip or drop; Teams: attach in the bot chat)

Attach a file with no text to get a *first look* (what loaded, anything odd, questions to ask, a suggested watch). The
file appears in the data panel on the left, and the chat focuses on it ("Focused on 1 of N files"; **Use all data**
widens it).

| Attach | Ask | Expected |
|---|---|---|
| Q4_Sales_Report.xlsx | What was total revenue? | **$117,370** (240 sales; the file's Total row is not counted again) |
| | Which region had the highest revenue? | **East, $37,485** (North $27,300, West $27,215, South $25,370) |
| | Who was the best rep in November 2025? | **Dan O'Neil, $9,515** |
| Inventory.xls | How many items are below their reorder level? | **10 of 60**, 111 units short; Item 6 is lowest (4 on hand); SKU codes keep their zeros (00006) |
| employees.csv | Average salary by department? | **Support $94,545 · Engineering $90,500 · Finance $90,182 · Sales $87,278** |
| Budget_2026.xlsx | How much is budgeted for Marketing in Q2? | **$12,900** (Apr–Jun) |
| | Total budget for January? | **$21,100** |
| Orders_and_Customers.xlsx | Total order amount by customer country? | **Mexico $22,788.02 · Canada $9,283.53 · USA $5,870.22** |
| cities.ods | What's the population of Austin? | **979,882** |
| Support_Tickets.csv | How many tickets are there? | **224** |
| | How many tickets have been open more than 7 days? | **21** (as of Dec 7, 2026) |
| | How many Billing tickets came in last week vs the weeks before? | **26** in the week of Nov 30, vs **6, 6, 4, 5** in the 4 weeks before |
| SunsetVillas_UnitList.xlsx | (attach only) | Loads 40 rows as a table, and says it *looks like a rent roll but isn't a recognised layout*, so patrol's rent-roll rules won't scan it. "How many units have no tenant?" → **4** |
| MapleCourt_RentRoll_messy.xlsx | What's vacancy at Maple Court? | Recognised as a **rent roll**: **120 units, 11 vacant** (9.2%), property **Maple Court** (not the company banner) |
| meeting-notes.txt | (attach only) | Refused: *.txt files are not supported* (the composer also refuses it before upload) |
| corrupted.xlsx | (attach only) | Refused: *not a valid Excel workbook. Is the file corrupted or renamed?* |

**Comparing files:** attach `Orders_and_Customers.xlsx` and `employees.csv` together; the chat focuses on both.
Questions that need data outside the focus: the bot says to choose **Use all data**.

## 2. Watches (patrol on your own data)

Ask in chat. The bot previews the rule on today's data and asks before saving; it then appears in
**Patrol → Rules** marked *From chat*. Press **Run patrol now** (or ask "run patrol") to see findings.

| Say | Expected preview | After patrol runs |
|---|---|---|
| "Keep an eye on my inventory and tell me whenever an item drops below its reorder level." | Flags **10** items today (threshold) | A finding "10 of 60 items below reorder level…", marked *From your watch* (no $ figure: the file has no unit costs) |
| "Watch for any sales rep whose weekly revenue falls more than 40% below their own recent average." | Flags **Dan O'Neil and Eve Kim** (week of Dec 22) | A finding explaining the drop (it's Christmas week) |
| "Tell me when Billing tickets in a week are more than double their recent average." | Flags **Billing**: 26 vs ~5 a week | A finding about the Billing spike, with what's driving it |
| "Flag every ticket open more than 7 days." | **Refused as too noisy** (21 hits); the bot proposes a tighter version, e.g. per agent or per category | |

Watches run with the real-estate rules on every upload and on the daily patrol; each hit is investigated and
checked by the critic. Delete a watch in Patrol → Rules (trash icon) or say "stop watching inventory".

## 3. Schedules on any data

- "Every Monday at 9am send me revenue by region from the Q4 sales report" → a report schedule (confirm first).
- "Remind me in 2 minutes to reorder item 6" → arrives in the inbox (or Teams).

## 4. Many files: the analyst finds the right table

`many-files/` holds 15 more business spreadsheets (marketing, invoices, fleet, energy, surveys…). Upload them all
with the files above (20+ tables), choose **Use all data**, and ask without selecting anything. With more than 8
tables the analyst no longer reads every table's description: it searches for the tables a question is about
(names, columns, file names, property names) and describes only those. Each answer ends with **Answered from**
and the files it used; Teams adds the same line.

| Ask | Expected source | Expected |
|---|---|---|
| What's our average NPS score? | Survey_Responses.csv (found by search: "NPS" is a column, not a file name) | 4.7 on 0–10; standard NPS −53.3 |
| Which vendors have unpaid invoices? | Vendor_Invoices.csv | 4 vendors, Initech owes the most |
| How much did we spend on electricity at Plant 1? | Energy_Usage.csv | $343,304, Jan–Nov 2026 |
| Compare order amount by country with Q4 revenue by region | Orders_and_Customers.xlsx (2 sheets), Q4_Sales_Report.xlsx | Says the two can't be joined; shows both |
