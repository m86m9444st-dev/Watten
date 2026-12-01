# Watten

Bayerisches Watten für vier Spieler – jeder spielt im Browser auf seinem eigenen Handy oder Laptop.
Ein kleiner Node.js-Server hält die Tische und Spielstände; die Karten der anderen sieht niemand.

## Auf Render veröffentlichen

1. Diesen Ordner als Repository auf GitHub (oder GitLab) hochladen.
2. Auf [render.com](https://render.com) **New → Blueprint** wählen und das Repository verbinden.
   Render liest `render.yaml` und legt einen kostenlosen Web Service an.
   (Alternativ **New → Web Service**: Build Command `npm install`, Start Command `npm start`.)
3. Nach dem Deploy bekommst du eine Adresse wie `https://watten-xxxx.onrender.com` – die schickst du deinen Mitspielern.

Hinweise zum kostenlosen Plan:
- Nach etwa 15 Minuten ohne Besucher schläft der Dienst ein. Der erste Aufruf danach dauert bis zu einer Minute.
- Tische liegen nur im Arbeitsspeicher. Bei einem Neustart oder neuen Deploy gehen laufende Partien verloren.

## Lokal starten

```bash
npm install
npm start
```

Dann `http://localhost:3000` öffnen (Port änderbar mit `PORT=8080 npm start`).
Im selben WLAN erreichen die anderen das Spiel unter `http://<IP-deines-Rechners>:3000`.

## So läuft eine Partie

1. Einer eröffnet einen Tisch (Gastgeber) und teilt Code oder Link.
2. Die anderen treten bei. Partner sitzen sich gegenüber. Freie Plätze kann der Gastgeber mit Bots füllen.
3. Über „Sprüche“ schickt jeder bayerische Sprüche an den Tisch.

Wer den Schlag ansagen soll, kann einmal pro Runde einen Tausch anbieten: Nimmt der andere an, sagt er den Schlag an und der Fragende die Trumpffarbe.

Gewinnt ein Team eine Partie, steigen beide Spieler eine Liga auf:
Stammtisch-Liga → Dorfwirt-Liga → Biergarten-Liga → Wiesn-Liga → Kini-Liga.
Die Liga wird im Browser des jeweiligen Geräts gespeichert.

Im Spiel zeigt die Tafel oben Punkte und Stiche beider Teams, jeder Spieler hat seine Stiche unter dem Namen.
Die gerade höchste Karte im Stich leuchtet golden; wenn du dran bist, sind deine stechenden Karten grün markiert.

## Dateien

- `server.js` – HTTP- und WebSocket-Server, Tische, Bots
- `game.js` – Spielregeln (Kritische, Schlag, Trumpf, Watten/Erhöhen, Punkte bis 18)
- `public/index.html` – der komplette Client
- `render.yaml` – Konfiguration für Render
- `test/sim.js` – Regeltests und 300 simulierte Bot-Partien (`npm test`)
