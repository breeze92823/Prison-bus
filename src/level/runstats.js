// What happened on this trip, for the star rating and the results card at the prison
// (finale.js). Every system just bumps a counter; reset() when a trip starts (ACCEPT).
export const run = {
  picked: 0, // prisoners boarded
  lost: 0, // prisoners taken back into custody (after a knockout)
  knockouts: 0,
  faints: 0,
  camps: 0, // bandit camps / villages cleared
  fought: 0, // roadblocks beaten in a fight
  tolls: 0, // Cash paid in tolls
  startHours: 0, // game clock at the start (hours since day 1, 0:00)
  reset(hours = 0) {
    this.picked = this.lost = this.knockouts = this.faints = this.camps = this.fought = this.tolls = 0
    this.startHours = hours
  },
}
