# Review run 1 (seed 1212, Farmlands, The Chieftain, default difficulty)

## 1. Story
I started with 37 people, rations 1.0 and a food and coal drain of -15 and -22 a day. I sold the starting stock and bought food and coal until it ran out around Year 3. After that the treasury sat at 0 for 15 years and I never had gold. Poor harvests, a blizzard, and a lost bandit fight (Y10) cut the population to 32. A winter famine (Y11) and fires (Y11-17) cut it to 27, then to 18 after a fire burned 20 huts. Rebellion ended the game on day 228 (Y19, winter) with 16 people. I did badly. It was hard and I never got a surplus, so it was not much fun. The only systems I could use were the ones the village could afford.

## 2. Potential bugs, issues, exploits
- Fire destroys most of the housing, and that kills the village. Y17 day 6 (summer): wooden huts went from 30 to 10, 8 people were homeless, and population dropped 27 to 18 within one season (homelessness penalty on health). Fires also destroyed the hunting cabin (Y15, a sizeable loss) and lumberjack size 2 to 1. With 0 gold and 0 wood there was no way to rebuild. The only fix I found was `downgrade wooden huts` then `build mud huts` (no wood needed), which is not obvious. Expected a fire not to be able to wipe out 2/3 of the housing in one event.
- Bandit raid, Y10 day 6 (summer). The event said "5 bandits vs army strength 0". I armed my 5 starting iron spears, and it became "6 bandits vs 6.15". I lost the battle, 2 of 5 soldiers survived, the raid still happened (storage taken, population 37 to 32, homeless), and a SECOND "bandit raid" popup appeared (5 bandits vs 3.69, "Pay tribute 26") with no way to answer it: `choose 3` printed nothing and it did not show in history. It looks like the raid report, but it is shown like a pending choice. Unclear whether the number of bandits scales with my army (5 to 6 after arming).
- Battle: ground advantage +30% for me, but the log says "The enemy is pressing hard" and the enemy won with 8.2 vs 6.2 total attack. I don't understand what the advantage does.
- Automatic check, error: `day 58, shares of goods: wood for charcoal kiln is 1.25 left over, expected nothing` (this was reported by the checks only).
- Population stayed at 1.0005 per day (very slow, on purpose), but it also fell without any dramatic cause during winters when coal was 0 and rations were 0.5-0.6. Population never recovered between shocks.

## 3. Difficult, unclear, annoying
- The start is a trap: rations 1.0 on food and coal give -15 and -22 a day, and the stock lasts about 2 days. It is not clear that the starting stone, bricks, iron (100 each) are meant to be sold for gold.
- Charcoal kilns eat wood, and wood is the limit for everything (building, upgrading, quarry, rebuilding after fire). Lumberjack output is almost exactly what the kilns burn. The tooltip text "Need 0.752 wood per worker" is there but the whole loop is hard to see.
- 1 gold only comes from selling stock. I found no regular income. The treasury at 0 means bandit tribute, buying food and coal in a crisis, and buying wood are all impossible.
- `read` hides events that have no choice (merchant boom, local miracle, fire): I only saw them in `history`/`events` afterwards. I found out about the fire only from "workers lost their jobs" messages. A fire message with the damage would help.
- Research goes only into spending: with 2 library workers I got about 1.7 research a day. Compared with the 1000 starting research, that is tiny, so research earned since the start is only about 150 in 228 days.

## 4. Things that should have been clear from the start
- That `buy`/`sell` are per inhabitant per day and last until cancelled (the early gold drain was from forgetting that I was still buying).
- That noble privileges cost 10% productivity but dropping one gives support 0.07 only for +2% productivity (I tested and reverted).
- That the game can really be lost by rebellion at support below 0 for a long time ("rebellion risk 102%"), and that rebellion support piles up slowly (0.26 at -0.09, 0.89 at -0.04..-0.12).
- That homelessness is a large health penalty (0.35 x homelessness^1.5).

## 5. Things learnt by playing that shouldn't be spelt out
- Selling start stock to fund food buying for the first 20 days.
- `downgrade` of huts to rebuild cheaply with labour only.
- Armed soldiers are protected from the raid, so arming at the last second saves them.

## 6. Suggestions
- Make the neighbour trade usable (I never had anything to trade) or give the player a regular small income.
- Make the start less lethal on rations 1.0, or warn on the first screen.
- Fire: make it hit buildings with fixed probability or let the player pay to limit it; it should not be able to take 20 of 30 huts.
- Show a message for every event that has no choice.
- The raid report should not look like a pending event.

## 7. Mistakes and a second run
- Mistakes: I kept the library staffed in the first years instead of saving workers for wood and food; I did not build a second lumberjack when I still had 500 labour time and 100 wood at day 1; I upgraded huts (200 labour, 100 wood) on day 1 and spent all the wood, which later made the kilns and every rebuild impossible. I let the treasury reach 0 in Y3 and never recovered. I did not keep a stock of wood. I never made soldiers or a gold buffer for raids. I took too long to notice the fires.
- Second run: keep the 100 wood; build lumberjack and hunting cabin (size 3) first; sell the starting stone/bricks/iron slowly and keep ~100 gold; research Quarrying early; do not upgrade the huts before there is a surplus; keep 5-10 soldiers; keep rations around 0.8 while stock lasts; keep a wood reserve for fire damage.

## 8. Automatic checks
Nothing new except the one error above (day 58, shares of goods: wood for charcoal kiln 1.25 left over, expected nothing; they want 6.05, there is 5.64). The other warnings were "population changes first" (known).

## 9. Numbers (from status, day 228: Year 19, Winter day 12)
Population 16, happiness 0.22, health 0.75, treasury 0, popular support -0.12, research stock 152 (about 150 earned since the start...), army 3 spearmen (strength about 3.7). SETTLEMENT LOST: Village 1 rebelled at day 228 (rebellion risk 102%), game over.
