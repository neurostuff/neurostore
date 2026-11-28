# Outreach

The NeuroVault outreach pilot: an author is sent a link, uploads their paper's maps, places them in analyses, and submits for admin approval.

## Language

**Automatic Grouping**:
A set of maps the system thinks belong together, shown as siblings under a "Automatic Grouping" header, only where two or more of them share a list. It exists so the author can move several maps to one analysis at once. It is not an object the author owns: it cannot be created, edited, deleted or assigned to. A grouping reduced to one map in a list shows no grouping.
In code a automatic grouping is a lead with its members. The word is not the author's to create, so never describe it as something they made.
_Avoid_: Group (as if authored), set

**Lead**:
The t, z or F map a automatic grouping is anchored on. Its suggested analysis is the one its members first inherit.
_Avoid_: Parent, statistic map

**Member**:
An effect or variance map the system paired with a lead. Shown beside the lead as a sibling, not nested inside it.
_Avoid_: Child, partner

**Suggestion**:
A placement the system made on upload and the author has not yet confirmed or rejected. Confirming or rejecting turns it into a user choice. Applies to a whole automatic grouping at once.
_Avoid_: Auto-assignment, set

**Placement**:
Where a map sits: on one analysis, on two (see Two-analysis map), or in Unassigned. A placement is either a suggestion or a user choice. Every map, lead or member, is placed on its own: moving one never moves another unless the author moves the grouping.

**User choice**:
A placement the author made or confirmed, including choosing no analysis for a map by rejecting it. The system never changes it.
_Avoid_: Manual assignment, author assignment

**Analyses list**:
The list of the paper's analyses, each holding the maps placed on it. Suggestions are confirmed or rejected here.
_Avoid_: Lane

**Unassigned list**:
The list of maps with no analysis, because the system found no fit or the author rejected the placement. It holds no suggestions.
_Avoid_: Pool

**Confirm** and **Reject**:
The author's two answers to a suggestion in the Analyses list. Confirm makes it a user choice. Reject sends the maps to Unassigned as a user choice of no analysis.

**Two-analysis map**:
A map placed on an analysis and on its reverse contrast, because it holds both directions: positive values for one, negative values for the other. At most two analyses, one matched straight and one on the map's negative values.
_Avoid_: Reversed map, flipped map

**Alert**:
A short flag about one map or one analysis. It has a label, a longer description, and a colour (success, warning, info or error) that says how much attention it needs. The author sees the label first and selects it to read the description. One issue raises one alert, never two.
_Avoid_: Warning, chip and alert as separate things, note, prompt

**Fit**:
How well a map's peaks line up with an analysis's reported coordinates: peaks match, matches negative values, left/right swapped, peaks not found, or can't check. A fit is the system's reading, not a decision, and it never moves a map.
_Avoid_: Outcome, score
