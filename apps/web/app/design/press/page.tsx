import { type Metadata } from "next";
import { preload } from "react-dom";
import { GROUNDS, HEADLINES, SKIES } from "@feed/press";
import { WEEKDAYS } from "@feed/ui-tokens/papers";
import { Pressroom } from "@/components/press/pressroom";
import { Nothing, Picture } from "@/components/press/sheets";
import "@feed/ui-tokens/css/papers.css";
import "@/components/press/press.css";

export const metadata: Metadata = { title: "Feed — the press" };

const NOTHING = [
  ["today", "Nothing happened today. Yet."],
  ["papers", "No papers so far."],
  ["search", "Nothing printed mentions “giraffe”."],
  ["clues", "Too early for a crossword."],
] as const;

/** An hour for each kind of ground, so that the row goes from morning to night. */
const HOURS = [22.9, 9.5, 18.2, 16.2, 12.6];
const PLACES = ["At home", "At work", "On the train", "In a shop", "Out"];
const SKY_NAMES = { clear: "clear skies", cloud: "clouds", rain: "rain", snow: "snow" };

/** A thought for each size of headline. */
const SAMPLES = [
  "Bread is a loud smell.",
  "Do pigeons know they live in a city?",
  "“Fridge” has a d in it and “refrigerator” doesn’t. Who approved this?",
  "Snow. It makes the whole street hold its breath, and then somebody’s dog comes out and has the best four minutes of the year.",
];

/** The press (spec 23): every movement, paper, size, picture and empty page of The Edition. */
export default function Press() {
  preload("/fonts/gloock-400-normal.woff2", {
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  });
  return (
    <main className="press paper-0">
      <h1>The press</h1>
      <p className="say">How The Edition looks and moves.</p>
      <h2>Motion</h2>
      <Pressroom />

      <h2>Papers</h2>
      <p className="say">One paper and one ink for each day of the week, by day and by night.</p>
      {(["day", "night"] as const).map((theme) => (
        <div className="swatches" key={theme} data-theme={theme}>
          {WEEKDAYS.map((name, weekday) => (
            <div key={name} className={`swatch paper-${weekday}`}>
              <b>{name}</b>
              <span className="soft">10:52 pm, at home</span>
              <span className="key main">Write</span>
            </div>
          ))}
        </div>
      ))}

      <h2>Headlines</h2>
      <p className="say">The shorter the thought, the larger it is set.</p>
      <div className="sizes">
        {HEADLINES.map(({ upTo, size }, i) => (
          <div key={size}>
            <p className="soft">
              {size} px, {(HEADLINES[i - 1]?.upTo ?? 0) + 1} to {upTo} letters
            </p>
            <p className="headline" style={{ fontSize: size }}>
              {SAMPLES[i]}
            </p>
          </div>
        ))}
      </div>

      <h2>Pictures</h2>
      <p className="say">
        Dots of one ink, from the hour, the moon, the weather and the kind of place.
      </p>
      <div className="pictures">
        {SKIES.flatMap((sky) =>
          GROUNDS.map((ground, i) => (
            <div key={sky + ground} className={`paper-${(i + SKIES.indexOf(sky)) % 7}`}>
              <Picture
                scene={{ hour: HOURS[i] as number, moon: 0.46, sky, ground, seed: sky + ground }}
                label={`${PLACES[i]}, ${SKY_NAMES[sky]}`}
              />
            </div>
          )),
        )}
      </div>

      <h2>Nothing yet</h2>
      <p className="say">A page with nothing on it has a picture of its own.</p>
      <div className="nothings">
        {NOTHING.map(([art, title], i) => (
          <div key={art} className={`paper-${(i + 3) % 7}`}>
            <Nothing art={art} title={title} />
          </div>
        ))}
      </div>
    </main>
  );
}
