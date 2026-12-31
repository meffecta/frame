/**
 * Said both on the board and in the editor: what the widgets are called, and
 * what has to be set before they can show anything. The editor's words build on these.
 */
export const shared = {
  Date: "Datum",
  "Weather now": "Vädret nu",
  "Day line": "Dagslinje",
  "Next 12 hours": "Närmaste 12 timmarna",
  "Coming days": "Kommande dagar",
  "Sunrise and sunset": "Soluppgång och solnedgång",
  "Everyone's day": "Allas dag",
  "Coming up": "Kommande",
  Notes: "Anteckningar",
  List: "Lista",
  "Dinner plan": "Middagsplan",
  Countdown: "Nedräkning",
  Birthdays: "Födelsedagar",
  "Electricity price": "Elpris",
  "QR code": "QR-kod",
  "Quote of the day": "Dagens citat",
  Text: "Text",
  "Empty space": "Tomrum",
  Everyone: "Alla",
  "set the place": "ange platsen",
  "add a calendar": "lägg till en kalender",
  "add people or a calendar": "lägg till personer eller en kalender",
  "only when the language is Swedish": "bara när språket är svenska",
  "set electricity area": "ange elområde",
  "set contact for the weather service": "ange kontakt för vädertjänsten",
};
export type SharedText = keyof typeof shared;
