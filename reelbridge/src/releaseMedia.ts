// Pausing a detached video does not necessarily cancel its HTTP range request.
// Release the browser's decoder and connection as soon as a player leaves the DOM.
export function releaseMedia(player: HTMLMediaElement | null) {
  if (!player) return;
  player.pause();
  if (!player.isConnected && player.hasAttribute("src")) {
    player.removeAttribute("src");
    player.load();
  }
}
