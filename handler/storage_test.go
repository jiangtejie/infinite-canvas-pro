package handler

import "testing"

func TestMatchesETag(t *testing.T) {
	cases := []struct {
		header string
		etag   string
		want   bool
	}{
		{"", `"abc"`, false},
		{`"abc"`, `"abc"`, true},
		{`W/"abc"`, `"abc"`, true},
		{`"other", "abc"`, `"abc"`, true},
		{"*", `"abc"`, true},
		{`"abcd"`, `"abc"`, false},
	}
	for _, tc := range cases {
		if got := matchesETag(tc.header, tc.etag); got != tc.want {
			t.Fatalf("matchesETag(%q, %q) = %v, want %v", tc.header, tc.etag, got, tc.want)
		}
	}
}
