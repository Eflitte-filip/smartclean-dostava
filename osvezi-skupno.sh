#!/bin/sh
# skupne datoteke iz portala (videz, nastavitve, odjemalec Supabase, pisave) — pred vsako objavo
P="$HOME/Developer/smartclean-portal"; D="$(cd "$(dirname "$0")" && pwd)"
mkdir -p "$D/fonts"
cp "$P/portal.css" "$P/config.js" "$P/supabase.js" "$D/"
cp "$P/fonts/archivo-latin-wght-normal.woff2" "$P/fonts/archivo-latin-ext-wght-normal.woff2" "$P/fonts/playfair-display-latin-700-normal.woff2" "$P/fonts/playfair-display-latin-ext-700-normal.woff2" "$D/fonts/"
