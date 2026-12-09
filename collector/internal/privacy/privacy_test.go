package privacy

import "testing"

func TestMessageTeaser(t *testing.T) {
	for _, tc := range []struct {
		name, text, want string
	}{
		{"English with spaces", "i am going out", "i am go..."},
		{"English word", "hello world", "hello..."},
		{"short", "hi", "hi"},
		{"exactly five", "hello  \t", "hello"},
		{"collapsed whitespace", "   a  b\tc\nd\u2003e f", "a b c d e..."},
		{"Arabic", "مرحبا بالعالم", "مرحبا..."},
		{"mixed Unicode", "猫 🐱 é à π 大", "猫 🐱 é à π..."},
		{"HTTPS", "   https://example.com hello", ""},
		{"HTTP", "(HTTP://example.com) hello", ""},
		{"WWW", "www.example.com", ""},
		{"inline URL", "hi https://example.com go", "hi go"},
		{"phone", "+20 (100) 123-4567 hello", ""},
		{"Arabic digits", "٠١٠١٢٣٤٥٦٧٨ مرحبا", ""},
		{"inline phone", "hi +20 (100) 123-4567 go", "hi go"},
		{"phone JID", "201001234567:1@s.whatsapp.net", ""},
		{"short LID", "123@lid hello", ""},
		{"group JID", "hi 123-456@g.us go", "hi go"},
		{"empty", "\t \n", ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			if got := MessageTeaser(tc.text); got != tc.want {
				t.Fatalf("MessageTeaser(%q) = %q, want %q", tc.text, got, tc.want)
			}
		})
	}
}
