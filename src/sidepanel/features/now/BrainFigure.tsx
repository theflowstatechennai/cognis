import { useId, useState } from 'react';
import type { ActivationProfile } from '../../../core/types';

type Region = keyof ActivationProfile['region_profile'];

interface RegionInfo { readonly name: string; readonly does: string }

const REGIONS: Record<Region, RegionInfo> = {
  DLPFC: { name: 'Prefrontal, outer', does: 'planning and holding things in mind' },
  mPFC: { name: 'Prefrontal, inner', does: 'thinking about people and meaning' },
  M1: { name: 'Motor strip', does: 'making movements' },
  Parietal: { name: 'Parietal', does: 'space, number and attention' },
  Temporal: { name: 'Temporal', does: 'language and what things mean' },
  Occipital: { name: 'Occipital', does: 'seeing' },
  Cerebellum: { name: 'Cerebellum', does: 'timing and smooth, practised action' },
  Hippocampus: { name: 'Hippocampus', does: 'forming and finding memories' },
  Amygdala: { name: 'Amygdala', does: 'emotional weight' },
  ACC: { name: 'Anterior cingulate', does: 'noticing errors and conflict' },
};

const WORDS = ['barely', 'a little', 'moderately', 'strongly', 'most of all'];

const CEREBRUM =
  'M40 146C27 140 20 124 23 106C27 80 44 58 68 43C94 26 128 17 164 17C206 17 246 30 271 55C292 76 301 103 297 127C294 146 281 159 263 164C249 178 226 183 202 181C184 196 152 206 121 201C97 197 82 186 80 171C64 168 50 157 40 146Z';
const CEREBELLUM =
  'M204 188C226 188 248 181 267 171C284 178 288 199 272 213C254 228 224 227 211 213C203 205 200 196 204 188Z';
const STEM = 'M184 194C192 208 196 224 201 242H221C214 226 209 208 207 189C200 191 192 193 184 194Z';

/** The central groove and the one above the temporal lobe: the two that make a brain readable. */
const DEEP_FOLDS = 'M182 17C176 34 186 46 178 62C171 77 177 90 166 108M80 171C92 160 100 146 122 141C148 135 172 136 196 124C208 118 214 108 226 104';
const FOLDS =
  'M158 18C151 36 160 48 152 64C146 78 150 88 142 101M207 22C200 38 209 50 200 66C194 78 198 86 190 96' +
  'M126 23C124 36 110 38 108 50C106 62 122 62 128 74M96 30C92 42 76 42 72 56C69 68 84 70 92 80C98 88 112 84 122 92' +
  'M52 58C56 70 44 78 46 92C48 104 64 98 72 108C78 116 92 108 106 118M27 98C38 100 34 114 44 120C54 126 66 122 74 132C80 138 88 134 94 140' +
  'M232 32C224 44 234 54 226 66C220 76 226 84 218 92M252 42C250 54 258 62 250 74C244 84 252 92 244 102C238 110 244 118 234 126' +
  'M278 64C268 72 276 84 266 92C258 100 268 108 262 118M297 112C286 112 284 124 274 124C264 126 266 138 254 140' +
  'M92 184C110 172 122 176 138 164C154 154 172 160 190 148C204 140 216 146 232 138M126 201C140 190 156 192 170 180C186 168 204 172 222 160C234 154 246 158 258 150';
const CEREBELLUM_FOLDS = 'M209 197C232 198 256 191 276 180M212 206C236 208 260 200 280 189M222 217C240 218 260 211 278 199';

/** Where each region's colour is laid, and how far it spreads. */
const SPOTS: Record<Exclude<Region, 'Cerebellum'>, readonly [cx: number, cy: number, rx: number, ry: number]> = {
  DLPFC: [96, 66, 46, 34],
  mPFC: [48, 116, 24, 28],
  M1: [168, 52, 17, 42],
  Parietal: [222, 68, 32, 38],
  Occipital: [276, 118, 24, 40],
  Temporal: [142, 178, 58, 21],
  ACC: [122, 112, 25, 14],
  Amygdala: [112, 158, 15, 12],
  Hippocampus: [186, 150, 28, 13],
};

/**
 * Which regions a kind of task is expected to lean on (activation_profiles.json). It is the same
 * for everyone doing that task: nothing here is measured from the user.
 */
export function BrainFigure({ profile }: { profile: ActivationProfile }) {
  const id = useId();
  const levels = profile.region_profile;
  const ranked = (Object.keys(REGIONS) as Region[]).sort((a, b) => levels[b] - levels[a]);
  const [picked, setPicked] = useState<Region | null>(null);
  const shown = picked ?? ranked[0];
  const pick = (region: Region) => ({ onPointerEnter: () => setPicked(region), onClick: () => setPicked(region) });
  const spots = Object.entries(SPOTS) as Array<[Exclude<Region, 'Cerebellum'>, (typeof SPOTS)['DLPFC']]>;
  // Strongest last, so a faint neighbour never covers it.
  const painted = [...spots].sort((a, b) => levels[a[0]] - levels[b[0]]);
  const [x, y] = shown === 'Cerebellum' ? [244, 200] : SPOTS[shown];

  return (
    <figure className="brain">
      <svg viewBox="14 10 292 234" role="img" aria-label={`Regions expected to matter most: ${ranked.slice(0, 3).map((r) => REGIONS[r].name).join(', ')}`}>
        <defs>
          <clipPath id={`${id}c`}><path d={CEREBRUM} /></clipPath>
          <filter id={`${id}b`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="8" /></filter>
        </defs>
        <path className="heat-0" d={STEM} />
        <path className={`region heat-${levels.Cerebellum}`} d={CEREBELLUM} {...pick('Cerebellum')} />
        <path className="folds" d={CEREBELLUM_FOLDS} />
        <path className="heat-0" d={CEREBRUM} />
        <g clipPath={`url(#${id}c)`}>
          <g filter={`url(#${id}b)`}>
            {painted.filter(([region]) => levels[region] > 0).map(([region, [cx, cy, rx, ry]]) => (
              <ellipse key={region} className={`heat-${levels[region]}`} cx={cx} cy={cy} rx={rx} ry={ry} />
            ))}
          </g>
          <path className="folds" d={FOLDS} />
          <path className="folds is-deep" d={DEEP_FOLDS} />
          {spots.map(([region, [cx, cy, rx, ry]]) => (
            <ellipse key={region} className="region" fill="transparent" cx={cx} cy={cy} rx={rx} ry={ry} {...pick(region)} />
          ))}
        </g>
        <circle className="pin" cx={x} cy={y} r="5" />
      </svg>
      <figcaption>
        <span key={shown} className="fade"><strong>{REGIONS[shown].name}</strong> {WORDS[levels[shown]]}: {REGIONS[shown].does}.</span>
      </figcaption>
      <ul className="region-list">
        {ranked.filter((r) => levels[r] >= 2).map((region) => (
          <li key={region}>
            <button type="button" aria-pressed={region === shown} onClick={() => setPicked(region)} onFocus={() => setPicked(region)}>
              <i className={`dot heat-${levels[region]}`} />{REGIONS[region].name}
            </button>
          </li>
        ))}
      </ul>
    </figure>
  );
}
