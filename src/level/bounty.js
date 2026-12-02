// Bandit bounties earned by clearing camps (camps.js), paid out at any police station desk
// (stops.js). Kept for the session across trips (not in the save).
import { addCash } from '../economy.js'

export const bounty = {
  owed: 0,
  camps: 0,
  add(cash) {
    this.owed += cash
    this.camps++
  },
  // Pays what is owed; returns the amount.
  collect() {
    const cash = this.owed
    if (cash > 0) addCash(cash)
    this.owed = 0
    this.camps = 0
    return cash
  },
}
