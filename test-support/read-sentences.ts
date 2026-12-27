/** Sentences as Drey reads them: how each has to be read, the language of the answer it stands in, the sentence. */
export const READ_SENTENCES = `
g|de|Guten Morgen, heute stehen drei Dinge an.
g|de|Die Rechnung ist bezahlt.
g|de|Ich habe die Notiz gefunden und ergänzt.
g|de|Fertig.
g|de|Gerne.
g|de|Ja.
g|de|Nein, das geht nicht.
g|de|Erledigt.
g|de|Alles klar.
g|de|Moment.
g|de|Am Freitag um 14:30 Uhr kommt der Klempner.
g|de|Der Zug fährt um 8:15 Uhr ab Gleis 7.
g|de|Das kostet 1.249,90 Euro.
g|de|Drei von sieben Prüfungen schlagen fehl.
g|de|Frau Schneider hat gestern angerufen.
g|de|Wann soll ich dich daran erinnern?
g|de|Zweitens: Milch, Brot und Käse einkaufen.
g|de|Eine Tabelle mit 4 Zeilen: Name, Größe, Datum.
g|de|Hier steht Code.
g|de|Soll ich die Seite im Handbuch schreiben?
g|de|Berlin, München und Hamburg stehen zur Wahl.
g|de|Danach starte ich das Programm neu.
g|de|Der Wind war kalt, die Hand fast taub.
g|de|Mehr dazu morgen.
e|en|The build is green since this morning.
e|en|Done.
e|en|Okay.
e|en|Sure.
e|en|Yes, that works.
e|en|Let me check the last commit.
e|en|Two things are still missing.
e|en|I found three notes about the trip to Norway.
e|en|Shall I write the page now?
e|en|Tests passed.
e|en|Here is some code.
e|en|A table with 3 rows: name, size, date.
e|en|The meeting with Jürgen Müller is at ten.
e|en|It takes 2.5 GB on the disk.
e|en|Restart the app to finish the update.
e|en|First, open the settings.
e|en|Nothing else changed.
e|en|That file does not exist.
e|en|Merge it after the review.
e|en|Send the invoice to Schneider before Friday.
e|en|Version 1.4.2 fixes the crash on startup.
e|en|Good question.
e|de|Done.
e|de|All checks have passed.
e|de|The file could not be opened.
g|en|Das habe ich notiert.
m|de|Der Build ist rot.
m|de|Bitte prüfe den letzten Commit im Backend.
m|de|Ich habe den Pull Request geöffnet.
m|de|Merge den Branch erst nach dem Review.
m|de|Der Release kommt am Freitag.
m|de|Die Tests laufen gerade in der Pipeline.
m|de|Ich habe die Änderung gemergt und deployt.
m|de|Im Changelog fehlt noch ein Eintrag.
m|de|Der Fehler heißt: file not found.
m|de|Klicke auf Install und warte kurz.
m|de|Das Feature hängt noch am Layout der Toolbar.
m|de|Der Worker hat einen Timeout.
m|de|Die Datei settings Punkt json ist kaputt.
m|de|Starte npm run build und schau dir die Ausgabe an.
m|de|Im Workspace liegen zwei neue Files.
m|de|Er sagte: this is not my problem.
m|de|Das Dashboard zeigt drei Tickets.
m|en|The note Einkaufsliste für Samstag is empty.
m|en|He wrote: das geht so nicht.
m|de|Der Cache ist voll, also habe ich ihn geleert.
m|de|Ein Bug im Frontend, vermutlich beim Login.
m|de|Die Funktion getUserName liefert null zurück.
g|de|Genau.
g|de|Verstanden, ich fange an.
g|de|Vielen Dank.
g|de|Schau mal in den Ordner Reisen.
g|de|Deine Schwester hat am 3. März Geburtstag.
g|de|Insgesamt 48 Dateien, davon 12 leer.
g|de|Erstens die Steuer, zweitens der Garten.
g|de|Klingt gut.
g|de|Leider nein.
g|de|Regen am Vormittag, später Sonne.
g|de|Herr Smith wohnt jetzt in Köln.
g|de|Das Haus in New York wurde verkauft.
e|en|Got it.
e|en|Nice.
e|en|No problem.
e|en|You have four open tickets.
e|en|Everything looks fine so far.
e|en|Remember to call the dentist tomorrow.
e|en|Step 2: copy the folder.
e|en|Click Install.
e|en|His name was Hans, and he lived in Köln.
e|en|Rain in the morning, sun later.
e|en|Saved.
e|en|Do you want me to go on?
e|en|Wait a moment.
e|de|Nothing to commit, working tree clean.
e|de|Permission denied.
m|de|Der Server antwortet mit Internal Server Error.
m|de|Das Repository hat zwei Remotes.
m|de|Ich würde einen Feature-Branch anlegen.
m|de|Der Linter meckert über einen Import.
m|de|Mach daraus ein Issue und setz ein Label.
m|de|Die Schaltfläche heißt Keep my changes.
m|de|Nach dem Rebase war der Stash weg.
m|de|Das Meeting mit dem Product Owner ist um zehn.
m|de|Die Antwort kommt als Stream vom Provider.
m|de|Dein Token ist abgelaufen.
m|de|Das ist ein Breaking Change.
m|en|The German word is Schaltfläche.
m|en|Search for Rechnung or Mahnung.
`.trim().split('\n').map((line) => line.split('|') as [reading: string, answer: string, text: string]);
