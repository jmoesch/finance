# Marknad 1.0.0

1. Packa upp zip-filen och lägg innehållet i ett GitHub-repo med render.yaml och server.mjs i roten.
2. Logga in på Render, välj New → Blueprint och anslut repot. Granska gratisplanen och välj Deploy Blueprint.
3. Öppna tjänstens HTTPS-adress i Safari. Välj Dela → Lägg till på hemskärmen.

Render kör både app och API. Din dator kan vara avstängd. För lokal provkörning med Node 22 eller senare, kör node server.mjs och öppna http://localhost:3000.

Appen frågar efter kurser var 15:e sekund i förgrunden. Varje rad visar Yahoos kurstid i svensk tid. Procenten beräknas mot föregående stängning enligt Yahoo. ES=F följer Yahoos löpande terminskontrakt. Valuta visas med fyra decimaler. Linjerna bygger på tillgängliga minutkurser. Fördröjning varierar per instrument. Yahoos inofficiella gränssnitt kan begränsa anrop från molnservrar. Hämtfel markeras även om en sparad kurs finns. Första anropet efter inaktivitet kan ta längre tid när gratisservern vaknar.
