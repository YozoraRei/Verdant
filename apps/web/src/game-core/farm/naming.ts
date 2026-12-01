/** "weird-substance" -> "Weird_Substance", "dead-pumpkin" -> "Dead_Pumpkin": the member names TFWR exposes in Python. */
export function tfwrName(id: string): string {
  return id.split("-").map(part => part[0].toUpperCase() + part.slice(1)).join("_");
}
