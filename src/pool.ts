import {
  teamIds,
  franchises,
  lots,
  nextOffer,
} from './season2027';
import type { AgentId } from './types';
import raw from './source.json';
import archive from './history.json';
import megaList from './mega.json';
export type Club = AgentId;
export { teamIds, franchises, nextOffer };
export const money = (l: number) =>
  l >= 100 ? '₹' + (l / 100).toFixed(2) + ' Cr' : '₹' + l + ' L';
export const roles = ['Batter', 'Keeper', 'All-rounder', 'Pacer', 'Spinner'];
export const modeName = { mini: 'Mini auction', mega: 'Mega auction' };
export type Mode = keyof typeof modeName;
export type Player = {
  id: number;
  name: string;
  country: string;
  role: string;
  base: number;
  set: string;
  cap: boolean;
  foreign: boolean;
  owner?: Club;
  mini?: Club;
  /** Set code on the mega auction list. */
  mega?: string;
};
export const byClub = <T>(fn: (id: Club) => T) =>
  Object.fromEntries(teamIds.map((t) => [t, fn(t)])) as Record<Club, T>;
// One primary role per player, aligned with the dated official retention list.
// Capital letters are capped for this fantasy scenario. Overseas players always count as capped.
const tags: Record<Club, string> = {
  CSK: 'SPbB pAAk pSSA BKBAS k',
  DC: 'bpAB KPPa PBKb aAas',
  GT: 'kpAa PAAK PksP paPs ASBBKA',
  KKR: 'baPK PpBs ABA b pSKpS',
  LSG: 'bBpb pab sKSPp kKpAA',
  MI: 'PpAP AaK s aBKPABBA',
  PBKS: 'APAA baAb k b bB p k P PpS',
  RCB: 'pPBP KKPa APK BpAs BA sBP',
  RR: 'bpAK APKs PPSA B PbpB sB',
  SRH: 'BbPP sKKP sPAP ppk s bP',
};
const prior: Record<string, Club> = {
  'Jack Edwards': 'SRH',
  'Rishabh Pant': 'LSG',
  'Zeeshan Ansari': 'SRH',
  'Harshal Patel': 'SRH',
  'Suryansh Shedge': 'PBKS',
  'Kuldeep Yadav': 'DC',
  'Sam Curran': 'RR',
  'Arshdeep Singh': 'PBKS',
  'Hardik Pandya': 'MI',
  'Gurnoor Singh Brar': 'GT',
  'Manimaran Siddharth': 'LSG',
  'Mohammed Shami': 'LSG',
  'Khaleel Ahmed': 'CSK',
  'Nathan Ellis': 'CSK',
  'T. Natarajan': 'DC',
};
const aliases: Record<string, string> = {
  'Abishek Porel': 'Abhishek Porel',
  'Himmat Singh': 'Himant Singh',
  'Allah Mohammad Ghazanfar': 'AM Ghazanfar',
  'Mahipal Lomror': 'Mahipal Lamror',
  'Mohammed Izhar': 'Mohammad Izhar',
  'Praveen Dubey': 'Pravin Dubey',
  'Emanjot Singh Chahal': 'Emanjot Chahal',
  'Yudhvir Singh': 'Yudhvir Charak',
  'R S Ambrish': 'R.S.Ambrish',
};
const releaseTeams: Club[] = ['CSK', 'DC', 'GT', 'KKR', 'LSG', 'MI', 'PBKS', 'RR', 'RCB', 'SRH'];
const origin: Record<string, string> = {
  'Akeal Hosein': 'West Indies',
  'Dewald Brevis': 'South Africa',
  'Jack Edwards': 'Australia',
  'Jamie Overton': 'England',
  'Noor Ahmad': 'Afghanistan',
  'David Miller': 'South Africa',
  'Kyle Jamieson': 'New Zealand',
  'Lungisani Ngidi': 'South Africa',
  'Tristan Stubbs': 'South Africa',
  'Glenn Phillips': 'New Zealand',
  'Jason Holder': 'West Indies',
  'Jos Buttler': 'England',
  'Kagiso Rabada': 'South Africa',
  'Rashid Khan': 'Afghanistan',
  'Tom Banton': 'England',
  'Cameron Green': 'Australia',
  'Finn Allen': 'New Zealand',
  'Rovman Powell': 'West Indies',
  'Sunil Narine': 'West Indies',
  'Tim Seifert': 'New Zealand',
  'Aiden Markram': 'South Africa',
  'Josh Inglis': 'Australia',
  'Nicholas Pooran': 'West Indies',
  'Sam Curran': 'England',
  'Corbin Bosch': 'South Africa',
  'Mitchell Santner': 'New Zealand',
  'Quinton de Kock': 'South Africa',
  'Ryan Rickelton': 'South Africa',
  'Sherfane Rutherford': 'West Indies',
  'Will Jacks': 'England',
  'Azmatullah Omarzai': 'Afghanistan',
  'Ben Dwarshuis': 'Australia',
  'Cooper Connolly': 'Australia',
  'Marcus Stoinis': 'Australia',
  'Xavier Bartlett': 'Australia',
  'Jacob Duffy': 'New Zealand',
  'Jordan Cox': 'England',
  'Josh Hazlewood': 'Australia',
  'Nuwan Thushara': 'Sri Lanka',
  'Phil Salt': 'England',
  'Romario Shepherd': 'West Indies',
  'Tim David': 'Australia',
  'Dasun Shanaka': 'Sri Lanka',
  'Donovan Ferreira': 'South Africa',
  'Jofra Archer': 'England',
  'Lhuan-dre Pretorius': 'South Africa',
  'Nandre Burger': 'South Africa',
  'Brydon Carse': 'England',
  'Eshan Malinga': 'Sri Lanka',
  'Heinrich Klaasen': 'South Africa',
  'Nathan Ellis': 'Australia',
  'Pat Cummins': 'Australia',
};
export const players: Player[] = lots.map((l, id) => ({
  id,
  name: l.name,
  country: l.country,
  role: l.role,
  base: l.base,
  set: l.code,
  cap: l.status === 'Capped' || l.country !== 'India',
  foreign: l.country !== 'India',
  owner: releaseTeams[(raw.rel as Record<string, number>)[aliases[l.name] ?? l.name]],
}));
export const miniSize = players.length;
for (const team of teamIds) {
  const codes = tags[team].replaceAll(' ', '');
  if (codes.length !== franchises[team].squad.length) throw Error('Role map ' + team);
  franchises[team].squad.forEach((label, i) => {
    const name = label.replace('*', ''),
      foreign = label.endsWith('*'),
      code = codes[i],
      role = roles['BKAPS'.indexOf(code.toUpperCase())],
      cap = foreign || code === code.toUpperCase();
    players.push({
      id: players.length,
      name,
      foreign,
      country: foreign ? origin[name] : 'India',
      cap,
      role,
      base: cap ? 200 : 30,
      set: 'Core',
      mini: team,
      owner: prior[name] ?? team,
    });
  });
}
// Player ratings were fitted with one flat reserve for everybody on a retention list.
const reserve = players.map((p) => ({ base: p.base, cap: p.cap }));
/** The mega auction list: 59 sets in calling order. scripts/mega-sets.py writes the file. */
export const megaPurse = megaList.purse;
export const megaSets = (megaList.sets as [string, [string, string, number, number][]][]).map(
  ([code, rows]) => ({
    code,
    ids: rows.map(([name, role, base, cap]) => {
      const p = players.find((x) => x.name === name);
      if (!p || p.mega) throw Error('Mega list: ' + name);
      p.mega = code;
      // Auction listings are official. Retained players take their role and reserve from this list.
      if (p.mini) {
        p.role = roles[['BA', 'WK', 'AL', 'FA', 'SP'].indexOf(role)]!;
        p.base = base;
        p.cap = p.foreign || cap === 1;
      }
      return p.id;
    }),
  }),
);
/** How the auction list describes a player. For squad rules, overseas players count as capped. */
export const status = (p: Player) =>
  p.cap && !/^U/.test(p.mini ? (p.mega ?? '') : p.set) ? 'capped' : 'uncapped';
export const stats = players.map((p) => {
  const h = (archive as Record<string, (string | number)[]>)[p.name];
  const lead = (raw.leaders as Record<string, number[]>)[p.name];
  const projected = h ? Number(h[9]) : 0;
  const strength = Math.min(
    1,
    Math.max(
      0.1,
      ((reserve[p.id]!.cap ? 0.18 : 0.1) +
        reserve[p.id]!.base / 1000 +
         (h ? Math.min(0.55, projected / 610) : 0.04)) * 0.9,
      lead?.length ? 0.59 + Math.min(0.4, lead[1] / (lead[0] ? 70 : 1800)) : 0,
    ),
  );
  return { strength, lead, h };
});
export const count = (ids: number[], fn: (p: Player) => boolean) =>
  ids.reduce((n, i) => n + Number(fn(players[i])), 0);
