# Reader fixture scripts

The reader preview runs on `fixtures/records.json`, a snapshot of canary records. These scripts rebuild it. They need Python 3.12+, Node 24 via nvm, and a fresh Alchemy profile (an auth error from wrangler means run `pnpm exec alchemy profile refresh` in `packages/infra`).

1. Export the events behind each story from canary D1 into `fixtures/raw/` (gitignored):

   ```bash
   cd packages/reader/scripts && mkdir -p ../fixtures/raw
   python3 -I export_story.py ../fixtures/raw/saudi.json 6 Houthi Saudi Sisi Egypt Aden Yemen Najran
   python3 -I export_story.py ../fixtures/raw/ukraine.json 6 Ukrain Zelensk Kyiv "St Petersburg" Starlink Oleshky Russian
   python3 -I export_story.py ../fixtures/raw/sanctions.json 6 sanction diesel Putin
   python3 -I export_story.py ../fixtures/raw/light.json 6 Netanyahu "Israel sets" France Alberta "Pope Leo" Wainwright
   ```

2. Build the records, grouping events into the stories listed in `build_fixtures.py` and enriching entities from Wikidata (images, flags, coordinates):

   ```bash
   python3 -I build_fixtures.py ../fixtures/raw ../fixtures/records.json
   ```

3. Read a story's records while writing its editorial in `fixtures/editorial.ts`:

   ```bash
   python3 -I story_brief.py ../fixtures/records.json st_egypt_saudi
   ```

4. Check every citation and the glance packing: `pnpm --filter @world-ledger/reader test`.

Canary moves on, so a rebuild changes the stories' events; the editorial cites event and claim ids and the test names any that no longer exist.
