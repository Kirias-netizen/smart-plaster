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

Home → Connect Smart Plaster → Pair. Pairing plays Searching…, then Smart Plaster found. Start Run plays a 15 km time-lapse in about 75 seconds. The clock and distance stay at 0:00 and 0.0 km until the Live screen has finished opening, then for about a second more, and only then count up. At 15.0 km the summary opens after about two seconds. Finish run still opens it immediately. Save run returns Home unpaired.

The full-screen drink alert opens only from `?alert` (or `#alert`) and from the hidden logo gesture. A normal run does not pop it on its own. `?pair` plays the pairing show and then starts the live run; pairing from inside the app still waits for Start Run.

A single tap on the three-bar mark on Home restarts the whole demo. On Live Run, the menu has the same restart.

## Presentation

These gestures are invisible on screen:

- Drink alert now: double-tap or long-press the three-bar mark on Live Run. A long-press on the Home mark does the same.
- Hot day / high load: triple-tap the Live Run title. Triple-tap again to turn it off. Numbers climb faster. Nothing is labeled.
- Restart the time-lapse at 0 km: long-press the distance figure.

Deep links, including from a slide:

- `?alert` opens Live Run and, after about a second, the full-screen drink alert
- `?demo` starts the time-lapse
- `?pair` opens the pairing show
- `?name=Prof.%20Hube` sets the wearer name
- `?hot` starts in the faster hot-day mode
- `?projector` uses the large type

Example: `https://kirias-netizen.github.io/smart-plaster/?alert&name=Prof.%20Hube`

Confirm on the full-screen alert logs 250 ml with electrolytes and the fluid balance rises. The alert tries a short beep and still works if the browser blocks audio.

## Mark

The three bars are the public-domain Adidas logo from Wikimedia Commons, used only inside the demo. The home-screen icon is a separate plaster-and-drop mark.
