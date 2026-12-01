# ApplySpace design reference

The implementation follows the Continuity page in the team’s [Figma design](https://www.figma.com/design/voc9ZipphFTPIiZNM5AyG3/Team8_IDSN523_Final-Project?node-id=119-3208). ApplySpace is the product name.

| Token | Value | Use |
| --- | --- | --- |
| Canvas | `#F3F8FB` | Workspace |
| Action | `#33CCFF` | Primary buttons with dark text |
| Archive | `#172B38` | Locked submission and primary text |
| Focus | `#006589` | Keyboard focus and links |
| Selection | `#DDF6FF` | Selected stage or version |
| Interview | `#E6DDFF` | Interview events |
| Confirmed | `#C9F3DF` | Submitted and offer statuses |
| Check | `#FFEBB0` | Information awaiting review |
| Error | `#FFDAD7` | Form errors |

Instrument Serif sets the headings and personal notes. Inter sets controls and records. Each status has a text label. The application table and Quick Recall use distinct role IDs, while the document library stores named versions that can be reused across applications.

A locked packet contains the exact materials retrieved by Quick Recall. Talking points belong to the interview brief. Source-linked points retain the original quotation when their wording changes.

## Design and implementation coverage

The page numbers below refer to the Team 8 Final Project PDF and the Team 10 FP1 Product and Experience Direction PDF. Final pp. 3–5 describe an earlier warm-neutral palette. The website uses the colors on the newer Continuity Figma page.

| Workflow | Working behavior | Design details still open | Design reference |
| --- | --- | --- | --- |
| Capture and correct a posting | Import a supported job link or paste the description, review the company, role, location and work arrangement, then save the source with the role. | Automatically recording the application from the employer’s browser tab and flagging conflicting phrases about remote eligibility. | FP1 pp. 5–8, Final p. 7, [capture review](https://www.figma.com/design/voc9ZipphFTPIiZNM5AyG3/?node-id=129-7412) |
| Choose materials and lock the packet | Compare two résumé versions side by side, choose a version, save a personal note and confirm what was sent. Quick Recall preserves that version. A PDF can also be dropped into the role file. | Suggested résumé ranking, automatic change highlights against a base résumé and a dedicated cover-letter field in the locked packet. | FP1 pp. 6–8, Final pp. 5–7, [résumé suggestion](https://www.figma.com/design/voc9ZipphFTPIiZNM5AyG3/?node-id=129-7676) |
| Manage applications and answer a recruiter | Search company, role or ID, sort and filter by hiring stage. Each role opens its own submission date, résumé, note, saved posting and next event. | An AI-generated call summary and the top three extracted job requirements. | FP1 pp. 7–8, Final pp. 4, 7, [call summary](https://www.figma.com/design/voc9ZipphFTPIiZNM5AyG3/?node-id=129-7772) |
| Match an interview invitation | Paste the recruiter’s message, link it to the relevant submission, and track interview rounds and outcomes. | Automatic invitation detection from email. | FP1 pp. 5, 7, [match an invitation](https://www.figma.com/design/voc9ZipphFTPIiZNM5AyG3/?node-id=132-7620) |
| Build the interview brief | Add personal or cited talking points, check original excerpts, edit, accept or dismiss. AI drafting requires a configured provider key. | Automatically identifying missing evidence, offering a dedicated verification reminder and drafting follow-up messages. | FP1 pp. 6–8, Final p. 7, [evidence check](https://www.figma.com/design/voc9ZipphFTPIiZNM5AyG3/?node-id=129-8223) |
| Schedule preparation | Pick a time before an interview, check for conflicts in ApplySpace and export the calendar as an iCalendar file. | Suggested free slots and live synchronization with an external calendar. | Final p. 7, [prep session selection](https://www.figma.com/design/voc9ZipphFTPIiZNM5AyG3/?node-id=129-8313) |

The Final sets a 60-second target for saving a packet and a 15-second target for recall. Record observed times during the three participant sessions before reporting results (Final pp. 6–9). [User test plan](user-test-plan.md)
