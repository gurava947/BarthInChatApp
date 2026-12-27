# INChat's opening film

`scene.js` draws it, `film.js` turns it into a video, `still.js` keeps the picture at 5 seconds. The story runs from 0 to 5 s; from 5 to 13 s is a round that ends as it began.

```sh
npm install --no-save @napi-rs/canvas   # and ffmpeg
node tools/opening/film.js public/brand/opening.mp4 29 && cp public/brand/opening.mp4 android/app/src/main/res/raw/opening.mp4
node tools/opening/still.js public/brand/opening.webp && cp public/brand/opening.webp android/app/src/main/res/drawable-nodpi/opening_still.webp
```

Then raise `CACHE_NAME` in `public/service-worker.js`, and build and sign the Android app.
