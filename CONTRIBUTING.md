# Contributing to UnitPriceHelper

Thank you so much for taking an interest in contributing to our UnitPriceHelper application!
😊

The following is a set of guidelines to contribute to UnitPriceHelper.

## Where the code lives ⚠️

The extension and the userscript are **generated** from shared sources. Do not
edit them directly — your changes will be overwritten by the next build.

| Edit this | It builds |
| --- | --- |
| `src/core.js` | both targets: units, converters, card discovery, ranking, sort control |
| `src/bootstrap-extension.js` | `extension/content_script.js` |
| `src/bootstrap-userscript.js` | `userscript/UnitPriceHelper.user.js` |
| `src/userscript-header.txt` | the userscript's Tampermonkey metadata block |

```
npm run build          # regenerate both targets
npm run build:check    # fail if the committed files are out of date
npm run test:unit
```

Both generated files are committed, because the extension has to load unpacked
and the userscript has to install straight from its raw GitHub URL. A unit test
fails if either drifts from `src/`.

Two constraints worth knowing before restructuring this:

- The userscript must stay a **single file**. It cannot pull the core in with
  `@require`, because Amazon's CSP blocks that and aborts the whole script.
- `src/core.js` must not touch the page on load — no observers, no listeners, no
  IIFE. It gets concatenated into both targets, so the bootstraps own all
  side effects.

If you change anything in the userscript metadata, **bump `@version`**.
Tampermonkey only applies an update when the version increases.

## Code of Conduct

This project and everyone participating in it is governed by the [UnitPriceHelper Code of Conduct](CODE_OF_CONDUCT.md). By participating, you are expected to uphold this code. Please report unacceptable behavior to any of the original contributors.

## How to Contribute🙄
  * [Before Starting](#before-starting🚥)
  * [Reporting Bugs](#reporting-bugs✋)
  * [Creating Issues](#creating-issues📢)
  * [Pull Request Process](#pull-request-process🏁)
  * [Function Enhancement](#function-enhancement🐱‍🏍)

### Before Starting🚥
- Make sure you fully understand the purpose of this project and know the coding style. You can refer to README.md and the code in extension/content_script.js.
- When contributing to this repository, please first discuss the change you wish to make via issue with the owners of this repository or email to mwang39@ncsu.edu before making a change.
- Before you create a new issue, please do a search in open issues to see if the issue has already been reported. 
### Reporting Bugs✋

This section guides you through submitting a bug report. 

- Use a clear and descriptive title for the issue to identify the problem.

- Describe the exact steps which reproduce the problem in as many details as possible.

- Provide specific examples to demonstrate the steps. 

- Describe the behavior you observed after following the steps and point out what exactly is the problem with that behavior.

- Explain which behavior you expected to see instead and why.
### Creating Issues📢
- Assigning an issue:
You can scroll through the issues and find something that you can work on and assign it to yourself.
- Closing an Issue:
You can close an issue after the development and testing for a feature or task is completed.

### Pull Request Process🏁
1. Write corresponding test cases to ensure it is not breaking the existing function. Create pull request and request for the code review. If the request is approved, merge to main-branch.
2. Update the README.md with details of changes to our extension, this includes new website where you make an adaptation, your test cases and files, exposed ports and useful file locations.
3. Increase the version numbers in any examples files and the README.md to the new version for your Pull Request.

### Function Enhancement🐱‍🏍
We hope to apply this extension to more shopping sites. So if you find any websites that adapt to our extension, please let us know or complete the adaptation by yourself! But remember that the unit prices appearing on the website should be consistent with our existing format.







