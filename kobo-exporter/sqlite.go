package main

// A small read-only SQLite reader: enough to walk ordinary tables, including
// changes still sitting in the write-ahead log. It never writes to the database.

import (
	"encoding/binary"
	"errors"
	"fmt"
	"math"
	"os"
	"regexp"
	"strings"
)

type db struct {
	f        *os.File
	wal      []byte
	overlay  map[uint32]int // page -> offset of its newest committed copy in wal
	pageSize int
	usable   int
}

func openDB(path string) (*db, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	h := make([]byte, 100)
	if _, err := f.ReadAt(h, 0); err != nil || string(h[:15]) != "SQLite format 3" {
		f.Close()
		return nil, errors.New("not a SQLite database")
	}
	d := &db{f: f, overlay: map[uint32]int{}}
	d.pageSize = int(binary.BigEndian.Uint16(h[16:]))
	if d.pageSize == 1 {
		d.pageSize = 65536
	}
	if d.pageSize < 512 {
		f.Close()
		return nil, errors.New("bad page size")
	}
	d.usable = d.pageSize - int(h[20])
	if wal, err := os.ReadFile(path + "-wal"); err == nil {
		d.loadWAL(wal)
	}
	p1, err := d.page(1)
	if err != nil {
		f.Close()
		return nil, err
	}
	if enc := binary.BigEndian.Uint32(p1[56:]); enc > 1 {
		f.Close()
		return nil, errors.New("unexpected text encoding")
	}
	return d, nil
}

func (d *db) loadWAL(w []byte) {
	if len(w) < 32 || binary.BigEndian.Uint32(w)&^1 != 0x377f0682 || int(binary.BigEndian.Uint32(w[8:])) != d.pageSize {
		return
	}
	pending := map[uint32]int{}
	for off := 32; off+24+d.pageSize <= len(w); off += 24 + d.pageSize {
		if string(w[off+8:off+16]) != string(w[16:24]) { // salts differ: leftovers from an older log
			break
		}
		pending[binary.BigEndian.Uint32(w[off:])] = off + 24
		if binary.BigEndian.Uint32(w[off+4:]) != 0 { // commit
			for p, o := range pending {
				d.overlay[p] = o
			}
			pending = map[uint32]int{}
		}
	}
	d.wal = w
}

func (d *db) page(n uint32) ([]byte, error) {
	if n == 0 {
		return nil, errors.New("bad page number")
	}
	if o, ok := d.overlay[n]; ok {
		return d.wal[o : o+d.pageSize], nil
	}
	b := make([]byte, d.pageSize)
	_, err := d.f.ReadAt(b, int64(n-1)*int64(d.pageSize))
	return b, err
}

func varint(b []byte) (int64, int) {
	var v uint64
	for i := 0; i < 8; i++ {
		v = v<<7 | uint64(b[i]&0x7f)
		if b[i] < 0x80 {
			return int64(v), i + 1
		}
	}
	return int64(v<<8 | uint64(b[8])), 9
}

func (d *db) walk(root uint32, depth int, row func([]any)) error {
	if depth > 40 {
		return errors.New("tree too deep")
	}
	p, err := d.page(root)
	if err != nil {
		return err
	}
	h := 0
	if root == 1 {
		h = 100
	}
	n := int(binary.BigEndian.Uint16(p[h+3:]))
	switch p[h] {
	case 5:
		for i := 0; i < n; i++ {
			c := int(binary.BigEndian.Uint16(p[h+12+2*i:]))
			if err := d.walk(binary.BigEndian.Uint32(p[c:]), depth+1, row); err != nil {
				return err
			}
		}
		return d.walk(binary.BigEndian.Uint32(p[h+8:]), depth+1, row)
	case 13:
		for i := 0; i < n; i++ {
			c := int(binary.BigEndian.Uint16(p[h+8+2*i:]))
			size64, k := varint(p[c:])
			c += k
			_, k = varint(p[c:])
			c += k
			if size64 < 0 || size64 > 1<<28 {
				return errors.New("bad row size")
			}
			size, local := int(size64), int(size64)
			if max := d.usable - 35; size > max {
				min := (d.usable-12)*32/255 - 23
				local = min + (size-min)%(d.usable-4)
				if local > max {
					local = min
				}
			}
			payload := append(make([]byte, 0, size), p[c:c+local]...)
			if local < size {
				next := binary.BigEndian.Uint32(p[c+local:])
				for len(payload) < size {
					o, err := d.page(next)
					if err != nil {
						return err
					}
					take := size - len(payload)
					if take > d.usable-4 {
						take = d.usable - 4
					}
					payload = append(payload, o[4:4+take]...)
					next = binary.BigEndian.Uint32(o)
				}
			}
			row(record(payload))
		}
		return nil
	}
	return fmt.Errorf("unexpected page type %d", p[h])
}

func record(b []byte) []any {
	hl, k := varint(b)
	var out []any
	body := int(hl)
	for i := k; i < int(hl); {
		t, n := varint(b[i:])
		i += n
		switch {
		case t == 0:
			out = append(out, nil)
		case t <= 6:
			w := []int{0, 1, 2, 3, 4, 6, 8}[t]
			v := int64(int8(b[body]))
			for _, x := range b[body+1 : body+w] {
				v = v<<8 | int64(x)
			}
			out = append(out, v)
			body += w
		case t == 7:
			out = append(out, math.Float64frombits(binary.BigEndian.Uint64(b[body:])))
			body += 8
		case t == 8 || t == 9:
			out = append(out, t-8)
		default:
			w := int(t-12) / 2
			out = append(out, string(b[body:body+w]))
			body += w
		}
	}
	return out
}

var constraint = regexp.MustCompile(`(?i)^(PRIMARY|UNIQUE|CHECK|FOREIGN|CONSTRAINT)\b`)

func columns(sql string) []string {
	a, z := strings.Index(sql, "("), strings.LastIndex(sql, ")")
	if a < 0 || z < a {
		return nil
	}
	var parts []string
	depth, start, body := 0, 0, sql[a+1:z]
	for i, r := range body {
		switch r {
		case '(':
			depth++
		case ')':
			depth--
		case ',':
			if depth == 0 {
				parts = append(parts, body[start:i])
				start = i + 1
			}
		}
	}
	parts = append(parts, body[start:])
	var cols []string
	for _, s := range parts {
		s = strings.TrimSpace(s)
		if s == "" || constraint.MatchString(s) {
			continue
		}
		cols = append(cols, strings.ToLower(strings.Trim(strings.Fields(s)[0], "\"`[]'")))
	}
	return cols
}

// table calls fn with a column getter for every row of the named table.
func (d *db) table(name string, fn func(get func(string) string)) (err error) {
	defer func() { // the database may change while it is being read
		if r := recover(); r != nil {
			err = fmt.Errorf("could not read %s", name)
		}
	}()
	var root uint32
	var cols []string
	err = d.walk(1, 0, func(r []any) {
		if len(r) >= 5 && r[0] == "table" && strings.EqualFold(fmt.Sprint(r[1]), name) {
			root = uint32(r[3].(int64))
			cols = columns(r[4].(string))
		}
	})
	if err != nil {
		return err
	}
	if root == 0 {
		return fmt.Errorf("no %s table", name)
	}
	idx := map[string]int{}
	for i, c := range cols {
		idx[c] = i
	}
	return d.walk(root, 0, func(r []any) {
		fn(func(c string) string {
			i, ok := idx[strings.ToLower(c)]
			if !ok || i >= len(r) || r[i] == nil {
				return ""
			}
			return fmt.Sprint(r[i])
		})
	})
}
