// 新协议使用独立端口，避免连接旧版单体工作台。
export async function studioPort(explicit?: string) {
  return Number(explicit ?? 4386);
}
