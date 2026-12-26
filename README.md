# Schwa

Practice the words you save on a Kobo.

- `app/`: the Android app. The screens are in `app/src/main/assets`, and `MainActivity.java` connects them to the phone.
- `kobo-exporter/`: the program that sends My Words from the Kobo to a shared Nextcloud folder.

## Build the app

Every push builds it on GitHub. Open **Actions**, choose the latest **Build app** run, and download `schwa-apk`. You can also open this folder in Android Studio.

Keep this repository private. `app/schwa.keystore` signs the app so updates install over the old version, and anyone who has it could sign an update too.

## Build the Kobo exporter

    cd kobo-exporter
    CGO_ENABLED=0 GOOS=linux GOARCH=arm GOARM=7 go build -trimpath -ldflags="-s -w" -o kobowords .

## Use your own dictionary

Copy a Kobo dictionary (`dicthtml-*.zip`) to the phone, then choose **Setup > Add a dictionary**. It is looked up before the built-in one and stays on the phone. The entries must be plain or gzipped HTML, as in the dictionaries from reader.dict. Kobo's own encrypted ones are refused.

The `dicts/` folder is ignored by git, so you can keep the files there.

## Data sources

Offline dictionary: Open English WordNet 2024 (CC BY 4.0), based on Princeton WordNet. `tools/build_dictionary.py` makes the files in `app/src/main/assets/dict`. Example sentences: Tatoeba (CC BY 2.0 FR).

Pronunciations: CMU Pronouncing Dictionary (`app/src/main/assets/cmudict-license.txt`). Definitions and recordings: Free Dictionary API and Wiktionary (CC BY-SA).
