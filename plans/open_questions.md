# Open questions for Vincent

To go through together at the end. Nothing here has been changed yet. Each has a suggestion, so "yes" is enough of an answer. Clear bugs are in Known Bugs in `dark_ages/knowledge.md` instead.

## Rules of the game

1. **Trying out rations on day 1 can ruin a new village.** Set the rations to 0 and back to 1 before pressing play: productivity stays at about 0.25 instead of 0.78, because health and happiness jump to their final values on day 1, and then there is too little food to recover.
   *Suggestion: everything you change on day 1 can be undone completely.*
2. **Traits, culture and religion can be changed at any moment**, also in the middle of a game, for free.
   *Suggestion: only before the first day.*
3. **Buying while bankrupt**: the Buy button accepts it, but nothing is bought until you have gold again. You can even end up buying and selling the same thing.
   *Suggestion: refuse it, and say why.*
4. **Upgrading a building of size 0 is free**, as the cost is per size.
   *Suggestion: only allow it from size 1.*
5. **"Surface Mining" does nothing in the Woodlands and Mountains**, but you need it for "Deep Mining".
   *Suggestion: leave it, but say so in its text.*
6. **Research after a rebellion**: the new faction starts with an empty research tree, and pays again for what the settlement already has. A settlement that joins a faction doesn't get the faction's earlier research either. Neither matters to the player yet.
   *Suggestion: leave it until the player can gain settlements.*

## Small oddities of goods and gold

7. People who arrive overnight have already eaten that day.
   *Suggestion: fine.*
8. Buying goods that don't fit in storage buys them at the high price and sells them at the low one.
   *Suggestion: only buy what fits.*
9. At exactly 0 gold, you stay bankrupt if you were, and not if you weren't.
   *Suggestion: fine.*

## Texts and play testing

10. Texts can say "Increase productivity of farm by -15%".
    *Suggestion: "Decrease ... by 15%".*
11. Unread messages block the screen. Should an LLM that plays through the command line have to read them first too?
    *Suggestion: yes, so that it plays the same game.*
