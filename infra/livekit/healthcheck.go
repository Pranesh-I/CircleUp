// The health check of the containers: the image has no wget or curl. Usage: healthcheck URL. Succeeds on status 200.
package main

import (
	"net/http"
	"os"
	"time"
)

func main() {
	client := http.Client{Timeout: 2 * time.Second}
	reply, err := client.Get(os.Args[1])
	if err != nil || reply.StatusCode != http.StatusOK {
		os.Exit(1)
	}
}
