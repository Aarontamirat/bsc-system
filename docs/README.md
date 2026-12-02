# BSC System Documentation

This documentation describes the Department Balanced Scorecard (BSC) System as it is implemented in this repository. Start with the guide that matches what you need to do.

For illustrated onboarding and training, use the [40-page PDF user manual](./manual/BSC_System_User_Manual.pdf) or the [editable 40-slide PowerPoint](./manual/BSC_System_User_Manual_Training_2026.pptx). Both include real application screenshots with demonstration data, unit and target-method explanations, worked calculations, and step-by-step user and administrator guides. See [manual authoring and previews](./manual/README.md).

## Choose a guide

| If you need to… | Read this |
| --- | --- |
| Learn what the system does and who uses it | [System overview](./system-overview.md) |
| Use the application with little or no technical experience | [User manual](./user-manual.md) |
| Set up departments, people, scorecards, and plans | [Administrator guide](./administrator-guide.md) |
| Build, validate, and maintain a scorecard | [Scorecard guide](./scorecards.md) |
| Enter monthly plans or actual results | [Monthly data guide](./monthly-data.md) |
| Read, filter, print, or export performance reports | [Reporting guide](./reporting.md) |
| Work safely with Excel templates and imports | [Excel import guide](./excel-import.md) |
| Understand roles, access, and security rules | [Access and security guide](./access-and-security.md) |
| Understand scores, weights, fiscal periods, and units | [Calculation reference](./calculation-reference.md) |
| Install, run, or deploy the system | [Operations guide](./operations.md) |
| Diagnose common problems | [Troubleshooting](./troubleshooting.md) |
| Understand the database and application structure | [Technical reference](./technical-reference.md) |

## What this system is for

The BSC System helps departments plan annual performance, record monthly results, calculate weighted performance, and produce department-level reports. It is an internal system; it does not expose a public API.

## Important conventions

- The fiscal year runs from **July through June**. For example, FY2026/2027 starts in July 2026 and ends in June 2027.
- A scorecard belongs to one department and one fiscal year. Only one scorecard can exist for that combination.
- Department hierarchy records reporting relationships. Each user's data visibility and write/review rights require explicit department grants; hierarchy does not combine plans, actual values, or scores from different departments.
- Amounts are never converted between units. Each activity is evaluated in its own unit.

## Documentation scope and maintenance

These guides reflect the current application behavior. When a feature, permission rule, calculation, database migration, or deployment setting changes, update the relevant guide in this folder in the same change.
