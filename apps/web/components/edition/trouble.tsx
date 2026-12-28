"use client";

// Where there is no page (spec 23): an address of nothing, and a page that broke. Each has a picture
// with the cat of the empty pages, says in a line what it is, and has a way out.
import { Component, type ReactNode } from "react";
import { weekday } from "@feed/shared/edition/words";
import { ALL, Art, range, Tail } from "./empty-art";
import { Key, Sheet } from "./parts";

/** The cat from the front, looking at something. `looks` says how its eyes go. */
const Face = ({ looks }: { looks: "about" | "guilty" }) => (
  <>
    <path
      className="inked-shape outlined"
      d="M-19-62L-21-88L-8-79Q0-82 8-79L21-88L19-62C16-46-16-46-19-62Z"
      strokeWidth="3"
      strokeLinejoin="round"
    />
    <g className="blinks">
      <ellipse className="paper-shape" cx="-8" cy="-66" rx="5.2" ry="5" />
      <ellipse className="paper-shape" cx="8" cy="-66" rx="5.2" ry="5" />
      <g className={`inked-shape looks-${looks}`}>
        <ellipse cx="-8" cy="-66" rx="2.1" ry="3.6" />
        <ellipse cx="8" cy="-66" rx="2.1" ry="3.6" />
      </g>
    </g>
    <path className="paper-shape" d="M-2-58.5h4l-2 2.2z" />
    <path
      className="paper-line"
      d="M0-56.3q-1 2.8-4 2.3M0-56.3q1 2.8 4 2.3"
      strokeWidth="1.3"
      strokeLinejoin="round"
    />
    <path className="paper-line" d={WHISKERS} strokeWidth="3" opacity="0.9" />
    <path className="ink-line" d={WHISKERS} strokeWidth="1.3" />
  </>
);
const WHISKERS = "M-13-58l-13-2M-13-55.5l-12 2.5M13-58l13-2M13-55.5l12 2.5";

const HOLE =
  "M-58 6L-46-22L-52-44L-26-52L-14-74L10-62L34-72L44-46L62-34L52-8L60 16L34 24L20 42L-6 32L-30 40L-38 20Z";
/** The pages pasted up beside the one that was asked for. */
const Beside = ({ at, dots }: { at: number; dots: (weight: 0 | 1 | 2) => string }) => (
  <g transform={`translate(${171 + at * 196} 0)`}>
    <path className="paper-shape edged" d="M-94 12h188v200H-94z" strokeWidth="2" />
    <path className="ink-line flat" d="M-80 32H80" strokeWidth="10" />
    <path className="ink-line flat" d={`M-80 48H${20 + ((at * at * 17) % 50)}`} strokeWidth="4" />
    <path
      className="edged"
      d="M-80 62h72v54h-72z"
      fill={dots((((at % 3) + 3) % 3) as 0 | 1 | 2)}
      strokeWidth="1.5"
    />
    <path
      className="ink-line flat"
      d={range(9)
        .map(
          (l) =>
            `M8 ${64 + l * 8}h${l === 8 ? 40 : 72}M-80 ${128 + l * 8}h${l % 4 === 3 ? 50 : 72}M8 ${140 + l * 8}h${l % 5 === 4 ? 44 : 72}`,
        )
        .join("")}
      strokeWidth="1.7"
      opacity="0.8"
    />
  </g>
);

/** An address that leads nowhere: the cat looks through a hole in the paper. */
const Hole = () => (
  <Art fills label="A cat looking out through a hole torn in a newspaper on a wall">
    {(dots) => (
      <>
        <rect {...ALL} height="206" fill={dots(2)} />
        {[-4, -3, -2, -1, 1, 2, 3, 4].map((at) => (
          <Beside key={at} at={at} dots={dots} />
        ))}
        <g transform="translate(171 0)">
          <path className="paper-shape edged" d="M-94 12h188v200H-94z" strokeWidth="2.5" />
          <path className="ink-line flat" d="M-80 32H80" strokeWidth="10" />
          <path className="ink-line flat" d="M-80 48H36" strokeWidth="4" />
          <path
            className="ink-line flat"
            d={range(17)
              .map((l) => `M-80 ${62 + l * 8}h72M8 ${62 + l * 8}h72`)
              .join("")}
            strokeWidth="1.7"
            opacity="0.8"
          />
          <g transform="translate(0 122)">
            <path
              className="paper-shape edged"
              d={HOLE}
              strokeWidth="2.5"
              strokeLinejoin="round"
              transform="scale(1.11)"
            />
            <clipPath id="the-hole">
              <path d={HOLE} />
            </clipPath>
            <path className="inked-shape" d={HOLE} />
            <g clipPath="url(#the-hole)">
              <path className="paper-shape" d={HOLE} />
              <path d={HOLE} fill={dots(1)} />
              <g className="peeks">
                <path className="inked-shape" d="M-40 62C-46 6-30-14 0-14C30-14 46 6 40 62Z" />
                <g transform="translate(0 100) scale(1.5)">
                  <Face looks="about" />
                </g>
              </g>
            </g>
            <path
              className="paper-shape edged"
              d="M-30 40L-38 20L-52 34ZM20 42L34 24L44 44ZM-26-52L-14-74L-34-72ZM44-46L62-34L64-54Z"
              strokeWidth="2.2"
              strokeLinejoin="round"
            />
            <path className="paper-line" d="M-22 30v12M14 32v10" strokeWidth="20" />
            <path className="ink-line" d="M-22 30v12M14 32v10" strokeWidth="15" />
            <path className="paper-line" d="M-25 44v4M-19 44v4M11 44v4M17 44v4" strokeWidth="1.6" />
          </g>
        </g>
      </>
    )}
  </Art>
);

const PRINTS = [
  [176, 150, 96],
  [200, 166, 104],
  [226, 152, 92],
  [250, 166, 84],
] as const;

/** A page that broke: a bottle has fallen over, and somebody was not there. */
const Ink = () => (
  <Art fills label="A bottle of ink that has fallen over, paw prints, and a cat that looks away">
    {(dots) => (
      <>
        <rect {...ALL} height="112" fill={dots(0)} />
        <path className="ink-line flat" d="M-900 112H1242" strokeWidth="2" />
        <path
          className="ink-line flat"
          d={range(13)
            .map((i) => `M${-880 + i * 170} 126h120M${-894 + i * 170} 136h132`)
            .join("")}
          strokeWidth="1.5"
          opacity="0.28"
        />
        <g transform="translate(0 -9)">
          <g className="spills inked-shape">
            <path d="M66 158C40 150 22 164 34 176C20 188 52 200 78 192C104 206 150 200 150 184C176 182 172 160 148 160C140 146 96 144 66 158Z" />
            <ellipse cx="22" cy="196" rx="9" ry="4" />
            <ellipse cx="168" cy="196" rx="6" ry="2.8" />
          </g>
          <path
            className="paper-line"
            d="M58 168q14-7 30-6M52 178q4 6 14 7"
            strokeWidth="2.2"
            opacity="0.85"
          />
        </g>
        <g transform="translate(64 128)">
          <g className="tips">
            <path
              className="paper-shape edged"
              d="M-46-26h50q6 0 6 6v32q0 6-6 6h-50q-6 0-6-6v-32q0-6 6-6z"
              strokeWidth="3.5"
            />
            <path
              className="inked-shape"
              d="M-50 8Q-22-2 10 6v6q0 6-6 6h-50q-6 0-6-6zM23-19h7v30h-7z"
            />
            <path className="paper-shape edged" d="M10-15h13v22H10z" strokeWidth="3.5" />
            <path className="paper-shape edged" d="M-36-17h24v15h-24z" strokeWidth="2" />
            <path className="ink-line flat" d="M-32-12h16M-32-7h10" strokeWidth="2" />
          </g>
        </g>
        <path className="inked-shape drips" d="M96 136q-5 9 0 12q5-3 0-12z" />
        <g transform="translate(128 112) rotate(12)">
          <path className="inked-shape" d="M-12 0a12 5 0 0 0 24 0v-8a12 5 0 0 0-24 0z" />
          <ellipse className="paper-shape edged" cy="-8" rx="12" ry="5" strokeWidth="2.5" />
        </g>
        {PRINTS.map(([x, y, turn], i) => (
          <g key={x} transform={`translate(${x} ${y}) rotate(${turn})`}>
            <g className="inked-shape paw" style={{ animationDelay: `${900 + i * 230}ms` }}>
              <ellipse cy="3" rx="6.5" ry="5.5" />
              <circle cx="-7.5" cy="-3.5" r="2.6" />
              <circle cx="-2.7" cy="-7.2" r="2.7" />
              <circle cx="2.7" cy="-7.2" r="2.7" />
              <circle cx="7.5" cy="-3.5" r="2.6" />
            </g>
          </g>
        ))}
        <g transform="translate(292 150) scale(1.05)">
          <Tail x={-20} y={-3} d="M0 0C-18 6-32-1-30-15C-29-25-20-26-17-19" />
          <path
            className="inked-shape outlined breathe"
            d="M-27 0C-36-28-22-58 0-60C22-58 36-28 27 0Z"
            strokeWidth="3"
          />
          <g className="turns-away">
            <Face looks="guilty" />
          </g>
        </g>
      </>
    )}
  </Art>
);

function Trouble({
  name,
  paper,
  start,
  title,
  about,
  picture,
  children,
}: {
  name: string;
  paper: number;
  /** It takes the place of a page that is on show. */
  start?: boolean;
  title: string;
  about: string;
  picture: ReactNode;
  children: ReactNode;
}) {
  return (
    <Sheet name={name} label={title} paper={paper} bar={children} start={start}>
      <div className="nothing trouble">
        {picture}
        <h2 className="headline">{title}</h2>
        <p className="say">{about}</p>
      </div>
    </Sheet>
  );
}

/** An address that is of nothing. */
export const Lost = ({ today, onFront }: { today: string; onFront: () => void }) => (
  <Trouble
    name="lost"
    paper={weekday(today)}
    title="That page was never printed."
    about="The address may be an old one."
    picture={<Hole />}
  >
    <Key main onClick={onFront}>
      To the front page
    </Key>
  </Trouble>
);

export const Broke = ({
  name,
  today,
  whole = false,
  onAgain,
}: {
  name: string;
  today: string;
  /** It is all there is on the page. */
  whole?: boolean;
  onAgain: () => void;
}) => (
  <Trouble
    name={name}
    paper={weekday(today)}
    start={whole}
    title="Somebody spilled the ink."
    about="This page broke. What you wrote is kept."
    picture={<Ink />}
  >
    <Key main onClick={onAgain}>
      Try again
    </Key>
    <Key className="key light" onClick={() => location.reload()}>
      Reload
    </Key>
  </Trouble>
);

interface Kept {
  name: string;
  today: string;
  /** What is on the sheet. */
  of: unknown;
  /** It could not even be read. */
  isUnread: boolean;
  /** Reads it again. */
  onAgain: () => Promise<void>;
  children: ReactNode;
}

/**
 * A sheet that breaks takes only itself with it. The rest of Feed goes on, and so does the blank
 * page: what is on it, and what was written, was never the broken sheet's.
 */
export class Keeps extends Component<Kept, { broke: boolean }> {
  override state = { broke: false };
  static getDerivedStateFromError = () => ({ broke: true });
  #sheet = () => document.querySelector<HTMLElement>(`.stage > [data-view="${this.props.name}"]`);
  override getSnapshotBeforeUpdate = () => this.#sheet()?.hidden === false;
  override componentDidUpdate(was: Kept, _: unknown, wasShown: boolean) {
    // The stage says what is on show, and knows nothing of a sheet that takes the place of another.
    const sheet = this.#sheet();
    if (sheet && wasShown) sheet.hidden = false;
    // Another story is not broken because this one was.
    if (this.state.broke && was.of !== this.props.of) this.setState({ broke: false });
  }
  #again = () => void this.props.onAgain().then(() => this.setState({ broke: false }));
  override render() {
    const { name, today, isUnread, children } = this.props;
    if (!isUnread && !this.state.broke) return children;
    return <Broke name={name} today={today} onAgain={this.#again} />;
  }
}
