// kobowords sends the words saved in "My Words" on a Kobo to a shared Nextcloud folder.
package main

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

//go:embed cacert.pem
var roots []byte

const fileName = "kobo-words.json"

type word struct {
	Text  string `json:"text"`
	Book  string `json:"book,omitempty"`
	Dict  string `json:"dict,omitempty"`
	Added string `json:"added,omitempty"`
}

type export struct {
	Version  int    `json:"version"`
	Exported string `json:"exported"`
	Words    []word `json:"words"`
}

func readWords(path string) ([]word, error) {
	d, err := openDB(path)
	if err != nil {
		return nil, err
	}
	defer d.f.Close()
	words, vols, titles := []word{}, []string{}, map[string]string{}
	err = d.table("WordList", func(get func(string) string) {
		if t := strings.TrimSpace(get("Text")); t != "" {
			words = append(words, word{Text: t, Dict: strings.TrimPrefix(get("DictSuffix"), "-"), Added: get("DateCreated")})
			vols = append(vols, get("VolumeId"))
			titles[get("VolumeId")] = ""
		}
	})
	if err != nil {
		return nil, err
	}
	// Book titles are a bonus: the words still go out if this part fails.
	_ = d.table("content", func(get func(string) string) {
		id := get("ContentID")
		if _, ok := titles[id]; ok && id != "" {
			titles[id] = get("Title")
		}
	})
	for i := range words {
		words[i].Book = titles[vols[i]]
	}
	return words, nil
}

func readConfig(path string) (map[string]string, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	c := map[string]string{}
	for _, l := range strings.Split(strings.TrimPrefix(string(b), "\ufeff"), "\n") {
		l = strings.TrimSpace(l)
		if k, v, ok := strings.Cut(l, "="); ok && !strings.HasPrefix(l, "#") {
			c[strings.TrimSpace(k)] = strings.TrimSpace(v)
		}
	}
	return c, nil
}

var shareRe = regexp.MustCompile(`^(https://.+?)(?:/index\.php)?/s/([A-Za-z0-9_-]+)`)

func upload(share, password string, body []byte) error {
	m := shareRe.FindStringSubmatch(share)
	if m == nil {
		return errors.New("The share link in config should look like\nhttps://your-cloud/s/abc123")
	}
	pool, err := x509.SystemCertPool()
	if err != nil {
		pool = x509.NewCertPool()
	}
	pool.AppendCertsFromPEM(roots)
	client := &http.Client{
		Transport:     &http.Transport{Proxy: http.ProxyFromEnvironment, TLSClientConfig: &tls.Config{RootCAs: pool}},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	first := 0
	// Newer Nextcloud address first, then the older one.
	for _, u := range []string{m[1] + "/public.php/dav/files/" + m[2] + "/" + fileName, m[1] + "/public.php/webdav/" + fileName} {
		req, err := http.NewRequestWithContext(ctx, "PUT", u, bytes.NewReader(body))
		if err != nil {
			return err
		}
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("X-Requested-With", "XMLHttpRequest")
		if password != "" || strings.Contains(u, "/webdav/") {
			req.SetBasicAuth(m[2], password)
		}
		res, err := client.Do(req)
		if err != nil {
			var ce *tls.CertificateVerificationError
			if errors.As(err, &ce) {
				return errors.New("The server's security certificate was not accepted.\nCheck the Kobo's date, and that the certificate is not self-signed.")
			}
			return errors.New("Could not reach Nextcloud.\nTurn on Wi-Fi, wait a moment and try again.")
		}
		io.Copy(io.Discard, io.LimitReader(res.Body, 1<<16))
		res.Body.Close()
		if res.StatusCode == 200 || res.StatusCode == 201 || res.StatusCode == 204 {
			return nil
		}
		if first == 0 {
			first = res.StatusCode
		}
	}
	switch first {
	case 401, 403:
		return errors.New("Nextcloud refused the upload.\nCheck the share password, and that the share allows editing.")
	case 404:
		return errors.New("Nextcloud could not find that share.\nCheck the link and password in config.")
	}
	return fmt.Errorf("Nextcloud answered with error %d.", first)
}

func run() (string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	dir := filepath.Dir(exe)
	database := "/mnt/onboard/.kobo/KoboReader.sqlite"
	if v := os.Getenv("KOBOWORDS_DB"); v != "" {
		database = v
	}
	var words []word
	for try := 0; try < 3; try++ {
		if words, err = readWords(database); err == nil {
			break
		}
		time.Sleep(200 * time.Millisecond)
	}
	if err != nil {
		return "", fmt.Errorf("Could not read My Words: %v", err)
	}
	body, err := json.MarshalIndent(export{1, time.Now().UTC().Format(time.RFC3339), words}, "", " ")
	if err != nil {
		return "", err
	}
	// Always keep a copy that can be picked up over USB.
	_ = os.WriteFile(filepath.Join(dir, fileName), body, 0o644)
	if len(words) == 0 {
		return "My Words is empty, so nothing was sent.", nil
	}
	c, err := readConfig(filepath.Join(dir, "config"))
	if err != nil || c["share"] == "" {
		return "", errors.New("Add your Nextcloud share link to\n.adds/kobowords/config")
	}
	if err := upload(c["share"], c["password"], body); err != nil {
		return "", err
	}
	return fmt.Sprintf("Sent %d words to Nextcloud.", len(words)), nil
}

func main() {
	msg, err := run()
	if err != nil {
		msg = err.Error()
	}
	fmt.Println(msg) // NickelMenu shows this in a pop-up
}
