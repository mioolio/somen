/** Boundary: display only the explicit WeChat alias supplied by the verified Contact fields. */
export function publicWechatAlias(alias) {
  return alias && !/^wxid_/i.test(alias) ? alias : '';
}
