# Review, run 2: seed 808, Marshlands, intended difficulty, preset The Scholar (same game, file run2.json)

## 1. Story
I replayed the same village using what run 1 taught me. On day 1 I sold 37 stone bricks and bought wood with the money. That paid for wooden huts and a toolmaker on day 1, and two more hunting cabins by day 3. I armed the 5 iron weapons at once and built a stone weapon maker on day 18. The library had 4 workers on day 14 and 6 on day 39. When the same bandit raid came on day 63, I paid the 31-gold tribute and lost nothing. Later I upgraded the toolmaker to an iron blacksmith and dug bog iron to keep it supplied. The run was clearly better, but not by as much as I hoped. The population still sits at about 39-40, so the only lever is productivity per worker, and that tops out at about +10-15%.

## 2. Potential bugs, issues and exploits
- **Building with labour you then take away: reproduced.** Run 2, day 39 (Y4 D3). I built a library with labour that included today's construction output, then moved 2 construction workers to the library on the same day. The checks report `[error] day 38, goods from nothing: labour time is 2.289, expected at most 1.018`. This is the same as run 1, day 104.
- **Today's trade counts for building but not for a tribute.** On day 1 I bought 18 wood (`buy wood 0.5`) and used it the same day to upgrade the mud huts (100 wood with only 101 in stock before the trade). In run 1 (day 63), gold from that day's sale could not pay the tribute. One of the two rules is wrong, or both need explaining.
- **The toolmaker upgrade throws away stone tools that would stack with iron tools.** Run 2, day 71 (Y6 D11). In the general productivity tooltip, "Productivity from stone tools" (+0.15 at full ration) and "Productivity from iron tools" (+0.25 × ration^0.8) are added *together*. The upgrade turns the only toolmaker into a blacksmith, destroys the stone tool stock, and afterwards `build toolmaker` is no longer offered. On the day of the upgrade productivity was 1.48, with both kinds of tools. It then fell to 1.30 when the stone tools ran out, and was 1.38 with 2 blacksmiths. So the 350-research upgrade gained only about +0.05 to +0.10 over 2 stone toolmakers, and it needs a supply of iron. Either stone and iron tools shouldn't stack, or you should be able to keep or rebuild a toolmaker.
- **Arming with today's weapons: still as in run 1.** I avoided it by arming on the day after.
- Raids probably scale with your army. In run 1 it was 5 bandits at army 0 (6 after I armed 4.8). In run 2 it was 7 bandits at army 12. That is three data points, so still a guess, but if true the tooltip should say so.

## 3. Difficult, unclear or annoying things
- **`sell` and `buy` add to the current amount, while `ration` sets it.** On day 22 I was selling 0.3 food per person and typed `sell food 0.05` to *reduce* it. That made it 0.35, and I lost about 40 food over 3 days before I noticed. The help does say "sell more", but it is very easy to misread next to `ration food 0.6`, which sets the value. Something like `sell food =0.05`, or a confirmation such as "now selling 0.35 per person", would help. The status line does show "Wanted sales", but only in `market`.
- Population was again static: 37 at the start, 39 on day 112. Over 112 days the only changes came from events (wolves -2 and -1, nomads +3 twice). As in run 1, this makes health, housing and growth almost irrelevant.
- The bandit raid is still the single most important event. Run 2 shows that a 31-gold reserve fully defuses it, so it is a test of whether you saw it coming, not of play.
- Labour stayed the bottleneck all game. With 2-4 construction workers at about 1 labour each, every 50-labour build (library, huts, blacksmith upgrade) took 2-3 weeks.
- Otherwise as in run 1.

## 4. Things you learnt that should have been clear from the start
- `sell`/`buy` are additive (see above).
- That the toolmaker upgrade removes stone tools for good.
- Otherwise as in run 1.

## 5. Things you learnt by playing that shouldn't be spelt out
- Selling the starting stone bricks (3.6 gold each) to buy wood (1.28) on days 1-3 is a strong opening. It turns unused bricks into the wood that is the early bottleneck, plus a gold reserve.
- Health has a productivity S-curve too (midpoint 0.2, bias 0.35), so it only matters if health collapses. Run 1 came close to that after the raid (target 0.49).
- Bog iron pit (Marshlands, after Stonecutting and Surface Mining): 1.75 iron per worker. Two workers keep two blacksmith workers running and still add +2.2 iron a day to the stock.
- A temporary happiness event (local miracle +0.2 for 18 days, warm spell +0.08) is a good time to cut the food ration (I went to 0.45). The same applies to coal during a blizzard.
- Nomads: a third choice, "Rob them (gain ~6 gold)", appeared in run 2 but not in run 1. Presumably that is because I had soldiers.

## 6. Suggestions and recommendations
- Make the stone and iron tool lines consistent (no stacking, or allow both buildings).
- Make `sell`/`buy` print the resulting amount per person, or give them a "set" form.
- Explain the trade timing rules: today's trade can be used for building but not for a tribute.
- Otherwise as in run 1.

## 7. Mistakes and a second run
What I did differently, and whether it worked (run 1 vs run 2 at the same days):

| Day | Run 1 | Run 2 |
|---|---|---|
| 13 (Y2 D1) | prod 1.08, library 2, food 65, coal 22, gold 9, army 0 | prod 1.23, library 2 (4 from day 14), food 114, coal 19, gold 45, army 5 iron spears |
| 25 (Y3 D1) | prod 1.11, research 2.2/day, happiness 0.45 | prod 1.23, research 4.9/day, happiness 0.46, gold 66, 8 soldiers |
| 49 (Y5 D1) | pop 36, prod 1.25, research 5.0/day, gold 22, army 0 | pop 36, prod 1.23-1.27, research 7.4/day, gold 66, army 12 (20 soldiers) |
| 61 (Y6 D1) | pop 39, happiness 0.46, health 0.93, prod 1.29, food 100, coal 71 | pop 39, happiness 0.47, health 0.92, prod 1.22, food 43, coal 32 |
| 63 | raid: lost all stock, 5 people, a hunting cabin size | raid: paid 31 gold tribute, lost nothing |
| 73 (Y7 D1) | pop 35, happiness 0.40, health 0.86, prod 1.25, food 25, coal 11 | pop 40, happiness 0.58, health 0.87, prod 1.30, food 51, wood 111, iron tools |
| 97 (Y9 D1) | pop 38, happiness 0.51, prod 1.29, research 5.2/day, gold 35 | pop 40, happiness 0.49, prod 1.38, research 8.3/day, gold 37 |
| 112 (Y10 D4) | pop 38, happiness 0.52, health 0.98, prod 1.25, gold 35 | pop 39, happiness 0.48, health 0.94, prod 1.38, gold 96 |

- What worked: getting tools, hunting and library on days 1-14 (prod 1.23 by day 1-13, compared with 1.08); having a defence and a gold reserve (the raid cost nothing); and about 50% more research per day for most of the game.
- What still went wrong:
  - On days 49-61 I trailed run 1 on productivity and stock. I ran 1 toolmaker instead of 2, and my food and coal stocks were low (coal 16 on day 49 after a blizzard).
  - I went into winter on day 58 with the peat bog at 4 workers after moving 2 to the farm in summer (coal -27 a day). I caught it the same day.
  - I lost about 40 food to the additive `sell`.
  - The blacksmith upgrade was a sidegrade (see above).
  - Stone piled up to 136 once the quarry wasn't needed, and I sold it cheaply.
- In a third run: keep 2 stone toolmakers and skip Iron Tools, or research it only once bog iron is running. Put the 350 research into Record Keeping or Brick Houses instead. Keep 1 kiln worker all year rather than juggling. Expand the library to 4 as early as labour allows. Keep 2 construction workers from day 1.

## 8. Automatic checks
New in run 2:
- `[error] day 38, goods from nothing: labour time is 2.289, expected at most 1.018. More is used today than there is.` (the same build-then-reassign exploit as run 1, day 104)
- `[text] day 90, effect: "Unlock coal pit" is no effect, as there is no such building here` (marked as known by the checks)

## 9. Numbers
Day 112 (Y10 D4, summer): population 39, happiness 0.48, health 0.94, treasury 96.03, general productivity 1.38, popular support 0.19, army strength 12 (15 stone spears, 5 iron spears), research 7.8 a day. Settlement not lost.
