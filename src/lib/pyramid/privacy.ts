export type PrivacyName = {
  name: string;
  anonymous?: boolean;
  anonymousResults?: boolean;
  anonNo?: number;
};

export function anonTag(player: { anonNo?: number }) {
  const number = player.anonNo && player.anonNo > 0 ? player.anonNo : 0;
  return number > 0 ? `**** ${number}` : "****";
}

export function overviewName(player: PrivacyName) {
  if (player.anonymous) return anonTag(player);
  return player.name;
}

export function resultName(player: PrivacyName) {
  if (player.anonymous || player.anonymousResults) return anonTag(player);
  return player.name;
}
