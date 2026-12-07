# Marknad 1.0.7

1. Packa upp zip-filen och lägg innehållet i ett GitHub-repo med render.yaml och server.mjs i roten.
2. Logga in på Render, välj New → Blueprint och anslut repot. Granska gratisplanen och välj Deploy Blueprint.
3. Öppna tjänstens HTTPS-adress i Safari. Välj Dela → Lägg till på hemskärmen.

Render kör både app och API. Din dator kan vara avstängd. För lokal provkörning med Node 22.23.3, kör `npm run check` och `npm start` och öppna http://localhost:3000.

Appen frågar servern efter kurser var 15:e sekund i förgrunden. Servern återanvänder senaste kurssvaret i en minut innan nästa förfrågan till Yahoo. Varje rad visar Yahoos kurstid i svensk tid. Procenten beräknas mot föregående stängning enligt Yahoo. ES=F följer Yahoos löpande terminskontrakt. Valuta visas med fyra decimaler. Linjerna bygger på tillgängliga minutkurser. Fördröjning varierar per instrument. Yahoos inofficiella gränssnitt kan begränsa anrop från molnservrar. Hämtfel markeras även om en sparad kurs finns. Första anropet efter inaktivitet kan ta längre tid när gratisservern vaknar.

Efter första laddningen kan appen öppnas från lokal cache och visa sparade kurser medan servern vaknar.

USA:s femårsränta (^FVX) visas i procent med dagsförändringen i baspunkter.

## Uppdatera befintlig tjänst

Lägg `README.md`, `render.yaml`, `server.mjs` och `package.json` i repots rot. Lägg filerna i zip-paketets `public` i repots `public`.

Render Blueprint använder Node 22.23.3 och kontrollerar `/healthz` utan att fråga Yahoo. Om tjänsten inte synkas via Blueprint, sätt motsvarande Node-version, buildkommando och hälsokontroll i den befintliga tjänstens inställningar.

Sparade kurser markeras tills första hämtningen är klar. Vid HTTP 429 pausar servern Yahoo-anropen enligt Retry-After eller med en ökande väntetid på minst 60 sekunder. Klientens uppdateringar fortsätter att visa senaste tillgängliga kurser med hämtfel under pausen.
