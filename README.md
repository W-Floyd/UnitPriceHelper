<p align="center"><img width="80" src="./images/logo.png"></p>

# Unit Price Helper

![GitHub Contributor](https://img.shields.io/github/contributors/W-Floyd/UnitPriceHelper)
![license](https://img.shields.io/github/license/W-Floyd/unitpricehelper)
![language](https://img.shields.io/github/languages/top/W-Floyd/unitpricehelper)
[![DeepScan grade](https://deepscan.io/api/teams/19191/projects/22531/branches/667106/badge/grade.svg)](https://deepscan.io/dashboard#view=project&tid=19191&pid=22531&bid=667106)
[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.7151932.svg)](https://doi.org/10.5281/zenodo.7151932)
![GitHub Build](https://img.shields.io/github/workflow/status/W-Floyd/UnitPriceHelper/run%20unit%20tests)

> **This is a fork** of [yzhu27/UnitPriceHelper](https://github.com/yzhu27/UnitPriceHelper), originally
> created by SE22 Group 7. It adds Amazon support and sorting by unit price. The DOI and DeepScan
> badges above refer to the original project. See [Attribution](#attribution).

## 
Unit Price Helper is an Google Chrome extension that allows to display the prices per unit for the products on multiple shopping sites, including Harris Teeter, Costco and Target.

Online shopping sites give us more choices of products, but to some extent, online shopping also increases the difficulty of selection. Most people tend to buy cheaper products, but which are cheaper? $18.38 for 48 Fl Oz or $27.49 for 101 Fl Oz? It's difficult to calculate each products' unit price manually. UnitPriceHelper is a solution to unit price comparation. It calculates the unit prices of products automatically and attach unit price tags to the product listing pages and product description pages, thus helping customers figure out each item's unit price.

## Introduction Video
[![project introduction](https://res.cloudinary.com/marcomontalbano/image/upload/v1665197301/video_to_markdown/images/youtube--dJazeKcEK_A-c05b58ac6eb4c4700831b2b3070cd403.jpg)](https://youtu.be/dJazeKcEK_A "project introduction")

## Features
- Display unit price tags on listing pages.
<p align="center"><img width="700" src="https://raw.githubusercontent.com/W-Floyd/UnitPriceHelper/main/images/feature_1.png"></p>

- Display unit price tags on product description pages.
<p align="center"><img width="700" src="https://raw.githubusercontent.com/W-Floyd/UnitPriceHelper/main/images/feature_3.png"></p>


## Supported Websites

- <a href="https://www.harristeeter.com/"><img src="https://searchlogovector.com/wp-content/uploads/2018/06/harris-teeter-logo-vector.png" width="200" /></a>

- <a href="https://www.costco.com/"><img src="https://upload.wikimedia.org/wikipedia/commons/thumb/5/59/Costco_Wholesale_logo_2010-10-26.svg/512px-Costco_Wholesale_logo_2010-10-26.svg.png" width="200" /></a>

- <a href="https://www.target.com/"><img src="https://chapelboromedia.s3.amazonaws.com/uploads/2018/11/14112305/TGT-logo.png" width="200" /></a>

More will be supported in the future...

## Installation

### Install from Google Web Store

- Install from [here](https://chrome.google.com/webstore/detail/unit-price-helper/edclfclmeehfhbdkoliopgbjgfifnoln)

### Install from GreasyFork

- Please make sure you already installed [tampermonkey](http://tampermonkey.net/) or [greasemonkey](http://www.greasespot.net/) to your browser
- Install Unit Price Helper from [greasyfork](https://greasyfork.org/zh-CN/scripts/452600-unitpricehelper)

### Manually install
- Git clone this repository.
```
git clone https://github.com/W-Floyd/UnitPriceHelper.git
```
- Open Google Chrome browser, click upper right three-dot "More" button $\rightarrow$ "More Tools" $\rightarrow$ "Extensions".
<p align="center"><img width="700" src="https://raw.githubusercontent.com/W-Floyd/UnitPriceHelper/main/images/install_1.png"></p>

- Turn on "Developer mode", then choose "Load unpacked".
<p align="center"><img width="700" src="https://raw.githubusercontent.com/W-Floyd/UnitPriceHelper/main/images/install_2.png"></p>

- Select <mark>**extension**<mark> folder in the UnitPriceHelper folder
  <p float="left">
  <img src="https://raw.githubusercontent.com/W-Floyd/UnitPriceHelper/main/images/install_3.png" width="450" /><img src="https://raw.githubusercontent.com/W-Floyd/UnitPriceHelper/main/images/install_4.png" width="450" /> 
  </p>
- Start your online shopping!

<br />
  
> **Note**
> 1) Make sure you allow the extension to read and change this page.
> <p align="center"><img width="450" src="https://raw.githubusercontent.com/W-Floyd/UnitPriceHelper/main/images/install_5.png"></p>
> 2) If the unit price tags doesn't appear, try to refresh your page.

## Building

The extension and the userscript are generated from one shared core, so a fix
lands in both. `extension/content_script.js` and
`userscript/UnitPriceHelper.user.js` are **generated — do not edit them**.

```
npm run build          # src/ -> extension/ and userscript/
npm run build:check    # verify the committed files match src/
npm run test:unit
```

See [CONTRIBUTING.md](./CONTRIBUTING.md#where-the-code-lives-️) for which source
file to edit.

## Languages

- JavaScript

## Style Checker and Code Fomatter

- IDE and Style Checker: [VSCode](https://code.visualstudio.com/)

- Code Style Formatter: [Beautify](https://marketplace.visualstudio.com/items?itemName=HookyQR.beautify)

- Code Syntax Checker : [Eslint](https://https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint) for Vscode plugin.

## Test and Coverage
| Statements                  | Branches                | Functions                 | Lines             |
| --------------------------- | ----------------------- | ------------------------- | ----------------- |
| ![Statements](https://img.shields.io/badge/statements-94.89%25-brightgreen.svg?style=flat) | ![Branches](https://img.shields.io/badge/branches-81.66%25-yellow.svg?style=flat) | ![Functions](https://img.shields.io/badge/functions-88.88%25-yellow.svg?style=flat) | ![Lines](https://img.shields.io/badge/lines-94.81%25-brightgreen.svg?style=flat) |
### Unit Test
  
  - [Mocha](https://mochajs.org/) and [Chai](https://www.chaijs.com/).
    
  - Setup
  
    From the repository root, run:
    ```
    npm install
    npm run test:unit
    ```
### Code Coverage
  
  - [Istanbul](https://istanbul.js.org/)

## Automated Analysis Tool

- [DeepScan](https://deepscan.io/dashboard#view=project&tid=19191&pid=22531&bid=667106)

<img width="1427" alt="deepScan" src="https://raw.githubusercontent.com/W-Floyd/UnitPriceHelper/main/images/deepscan.png">

## Contributors

**Original authors — SE22 Group 7** ([yzhu27/UnitPriceHelper](https://github.com/yzhu27/UnitPriceHelper))
- Pinxiang Wang
- Jiayuan Huang
- Yuheng Zhu
- Mengzhe Wang
- Yiran Zhu

**This fork**
- [W-Floyd](https://github.com/W-Floyd)

## Attribution

This project is a fork of **[yzhu27/UnitPriceHelper](https://github.com/yzhu27/UnitPriceHelper)**,
created by SE22 Group 7 (NC State University) and released under the MIT License,
Copyright (c) 2022 Yang. That notice is retained in [LICENSE](./LICENSE), alongside
Copyright (c) 2026 William Floyd for the changes made in this fork. The project
remains MIT licensed.

The original work is archived with a DOI:

- Zhu, Y., Wang, P., Huang, J., Wang, M., & Zhu, Y. *UnitPriceHelper*.
  [10.5281/zenodo.7151932](https://doi.org/10.5281/zenodo.7151932)

Everything in this repository that predates the fork — the extension architecture, the
Harris Teeter / Costco / Target converters, the test fixtures, the documentation and the
introduction video — is the original authors' work.

Changes made in this fork:

- Amazon support (listing and detail pages) in the userscript and extension
- Sorting by unit price, with unit-family normalization so `$/fl oz` is never
  ranked against `$/count`
- A HAR-to-fixture tool that strips personal data from captured pages
- Unit tests covering the above
