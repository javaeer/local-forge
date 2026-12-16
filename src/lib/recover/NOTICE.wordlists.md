# Word list attribution

## `common-passwords.txt` — SecLists (100k most used, NCSC)

`common-passwords.txt` is the `100k-most-used-passwords-NCSC.txt` list from
[SecLists](https://github.com/danielmiessler/SecLists) by Daniel Miessler, Jason
Haddix, and contributors, ordered by real-world frequency. SecLists is distributed
under the **MIT License**:

> MIT License. Copyright (c) 2021 Daniel Miessler
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of
> this software and associated documentation files, to deal in the software without
> restriction, including the rights to use, copy, modify, merge, publish, distribute,
> sublicense, and/or sell copies, subject to including the above copyright notice.
> The software is provided "as is", without warranty of any kind.

The underlying data originates from the UK National Cyber Security Centre (NCSC)
"Have I Been Pwned" analysis of breached passwords.

## `wordlist.txt` — SCOWL

`wordlist.txt` is derived from **SCOWL (Spell Checker Oriented Word Lists)** by
Kevin Atkinson — specifically the American English list distributed with Debian's
`wamerican` package. It was lowercased, filtered to alphabetic entries of length
2–16, and de-duplicated.

Project page: http://wordlist.sourceforge.net/

## SCOWL copyright / license

The collective work is Copyright 2000-2011 by Kevin Atkinson.

> Copyright 2000-2011 by Kevin Atkinson
>
> Permission to use, copy, modify, distribute and sell these word lists, the
> associated scripts, the output created from the scripts, and its documentation
> for any purpose is hereby granted without fee, provided that the above copyright
> notice appears in all copies and that both that copyright notice and this
> permission notice appear in supporting documentation. Kevin Atkinson makes no
> representations about the suitability of this array for any purpose. It is
> provided "as is" without express or implied warranty.

Portions of SCOWL derive from the Moby (TM) Words II package (public domain) and
other freely distributable sources; see the SCOWL README for the full breakdown.

## Fonts — Inter & Space Grotesk (SIL OFL 1.1)

The UI self-hosts two typefaces under the SIL Open Font License 1.1:

- **Inter** — Copyright The Inter Project Authors (https://github.com/rsms/inter)
- **Space Grotesk** — Copyright The Space Grotesk Project Authors
  (https://github.com/floriankarsten/space-grotesk)

Full license text is bundled next to the font files at
`assets/fonts/Inter-OFL.txt` and `assets/fonts/SpaceGrotesk-OFL.txt`.
