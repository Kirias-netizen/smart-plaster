# Smart Plaster

Clickable iPhone demo of a Smart Plaster feature for the adidas Running app. A clip-on sensor on a plaster reads sweat rate and sodium loss during a run and suggests when and how much to drink.

All figures are example data. This is a training tool, not a medical device. Drink advice stays brand-neutral.

## Try it

GitHub Pages serves this folder from the repository root. Locally:

```bash
python3 -m http.server 8080
```

Then open the site on your phone. In Safari: Share → Add to Home Screen, and launch **Smart Plaster** for the full-screen app. The first online visit caches the app, so a later run still works if Wi-Fi drops.

## Flow

Home → Connect Smart Plaster → Pair → Start Run. The live screen keeps its own clock, pace, and sensor totals. A drink alert appears after a few seconds. Finish run opens the summary. Save run returns Home to a fresh, unpaired state.

Tap the three-bar mark on Home to restart the demo. On Live Run, the menu has the same restart.

## Mark

The three bars are the public-domain Adidas logo from Wikimedia Commons, used only inside the demo. The home-screen icon is a separate plaster-and-drop mark.
