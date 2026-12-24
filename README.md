# mobile-finance-tracking-app

**Odds on me**: a phone-first personal finance tracker. It shows net worth, spending, budgets, bills and goals, and forecasts how likely each budget and goal is by simulating your own spending. A Markets tab turns them into Yes/No calls with play points (never real money).

## Files

| File | What it does |
| --- | --- |
| `index.html`, `style.css` | Page shell and styles, light and dark |
| `app.js` | Screens, forms, import, saving |
| `engine.js` | Forecasts and odds. Pure functions, no page code |
| `test.js` | Engine tests |
| `ui.test.js` | Phone-sized browser tests against a stand-in database |

## Run it

There is no build step. Serve the folder and open it, for example `python3 -m http.server`.

The app runs as a Claude artifact, which provides saving, sign-in and the optional import reader through `window.claude`. Opened anywhere else it still works, but entries last only until you close the page.

## Test it

`node test.js` needs only Node. `bash run.sh` runs everything and needs [Playwright](https://playwright.dev) with Chromium.
