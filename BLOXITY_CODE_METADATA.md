# Boxity SDK declarations (read by the SDK audit; reviewers see the reasons)

canDie: true
hasScore: true

Death: the player faints from hunger and can be knocked out by a prisoner; both use the death screen.
Score: leaderboards `wins` and `escapes`, reported by the game server.

clientDir: .
buildCommand: npm run build
distDir: dist

notApplicable:
- iap: Nothing in this game is sold for Gems (project rule). Every item is bought with in-game Cash or Wins.
- gameStore: No Gem store, for the same reason.
- avatarItemPurchase: The game sells no portal avatar items.
- hubGames: Prison Bus is a single game, not a hub.
- partyEnable: Parties are seated by the Boxity matchmaker (hosted game, 20-player rooms); the game adds no party code.
