# Live-DIC

One user = one DIC. Each account is tied to a single store and can only read/write that store's data.

## Adding a new user / DIC
1. Firebase Console > Authentication > Users > Add user (e.g. `ana@rr7024.app`; the app turns the username `ana` into that e-mail).
2. Copy that user's **User UID**.
3. Firestore Database > Start collection `users` > Document ID = the UID, fields:
   - `storeId` (string) e.g. `RR7031`  (this becomes the data folder: `stores/RR7031/...`)
   - `storeName` (string) e.g. `RR Some Branch`
4. Done. Two accounts with the same `storeId` share one DIC; different `storeId` = fully separate.

Existing data lives under `stores/RR7024`, so give your current account `storeId = RR7024`.

## Help assistant (❓ Help button)
- Big tap cards for each guide, plus a box to type a question (typos and Taglish are understood).
- Each guide shows a short video from the `videos/` folder, numbered steps, and a "Take me there" button.
- Add or edit guides in `index.html` -> search for `HELP_TOPICS` (one entry per guide).
- Questions it could not answer, and "No, it didn't help" votes, are saved in Firestore at `stores/<storeId>/helpLog`.
