// The state a page opened from the menu (NavBar) carries, so the page can tell a pick in the menu
// from a link or a button elsewhere.
export const FROM_MENU = { fromMenu: true };

/** Whether `location` (React Router's) was reached by a pick in the menu. */
export function cameFromMenu(location) {
  return location.state?.fromMenu === true;
}
