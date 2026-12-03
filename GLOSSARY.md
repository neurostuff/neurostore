# Outreach

The NeuroVault outreach pilot: an author is sent a link, uploads their paper's maps, places them in analyses, and submits for admin approval.

## Language

**Automatic Grouping**:
A set of maps the system thinks belong together, shown as siblings under an "Autogrouped" header, only where two or more of them share a list. It exists so the author can move several maps to one analysis at once. It is not an object the author owns: it cannot be created, edited, deleted or assigned to. A grouping reduced to one map in a list shows no grouping.
In code an automatic grouping is a `Group`: a lead with its members. The word is not the author's to create, so never describe it as something they made.
_Avoid_: Group (in author-facing text, as if authored), set

**Lead**:
The t, z or F map an automatic grouping is anchored on. Its suggested analysis is the one its members first inherit.
_Avoid_: Parent, statistic map

**Member**:
An effect or variance map the system paired with a lead. Shown beside the lead as a sibling, not nested inside it.
_Avoid_: Child, partner

**Suggestion**:
A placement the system made on upload and the author has not yet approved or rejected. Approving or rejecting turns it into a user choice. Each row is answered on its own; an automatic grouping also offers Approve all and Reject all for the rows in it that are still suggestions.
_Avoid_: Auto-assignment, set

**Placement**:
Where a map sits: on one analysis, on several (see Shared map), or in Unassigned. A placement is either a suggestion or a user choice. Every map, lead or member, is placed on its own: moving one never moves another unless the author moves the grouping.

**User choice**:
A placement the author made or approved, including choosing no analysis for a map by rejecting it. The system never changes it.
_Avoid_: Manual assignment, author assignment

**Analyses list**:
The list of the paper's analyses, each holding the maps placed on it. Suggestions are approved or rejected here.
_Avoid_: Lane

**Unassigned list**:
The list of maps with no analysis, because the system found no fit or the author rejected the placement. It holds no suggestions.
_Avoid_: Pool

**Approve** and **Reject**:
The author's two answers to a suggestion in the Analyses list, shown as small text buttons on each row and as "Approve all" and "Reject all" on a grouping while a row in it is undecided. Approve makes the placement a user choice. Reject takes the map off that analysis as a user choice of no analysis; a map left on no analysis shows in Unassigned. The code and API still call this confirm (`confirm()`, `confirm_keys`).
_Avoid_: Confirm (in author-facing text)

**Shared map**:
One file placed on several analyses, for example because it holds both directions of a contrast. It is one map, not a map with copies: it shows as an identical, fully editable row on each of its analyses, and each row is placed, approved, rejected and removed on its own. There is no original row and no clone.
_Avoid_: Original, clone, linked map, copy, two-analysis map, reversed map, flipped map

**Same map assigned to N analyses**:
The info-colour chip on every row of a shared map, giving how many analyses the map is on; expanding it lists the other analyses as links. The rows also share a colour band, a hash of the upload id, which means only "this file appears more than once"; a file on one analysis has no colour.
_Avoid_: Linked chip, clone tag

**Alert**:
A short flag about one map or one analysis. It has a label, a longer description, and a colour (success, warning, info or error) that says how much attention it needs. The author sees the label first and selects it to read the description. One issue raises one alert, never two.
_Avoid_: Warning, chip and alert as separate things, note, prompt

**Fit**:
How well a map's peaks line up with an analysis's reported coordinates: peaks match, matches negative values, left/right swapped, peaks not found, or can't check. A fit is the system's reading, not a decision, and it never moves a map.
_Avoid_: Outcome, score
