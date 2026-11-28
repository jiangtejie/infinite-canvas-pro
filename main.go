package main

import (
	"log"
	"net"
	"strings"

	"github.com/jiangtejie/infinite-canvas-pro/config"
	"github.com/jiangtejie/infinite-canvas-pro/handler"
	"github.com/jiangtejie/infinite-canvas-pro/router"
	"github.com/jiangtejie/infinite-canvas-pro/service"
)

func main() {
	if err := config.Load(); err != nil {
		log.Fatal(err)
	}
	service.LogOutboundProxy()
	if err := service.EnsureDefaultAdmin(); err != nil {
		log.Fatal(err)
	}
	if err := service.EnsureDefaultAgentSkills(); err != nil {
		log.Fatal(err)
	}
	if err := service.EnsureDefaultRechargePackages(); err != nil {
		log.Fatal(err)
	}
	service.StartPromptSyncScheduler()
	service.StartCanvasProjectCleanupScheduler()
	service.StartPublishMediaCleanupScheduler()
	service.StartStorageCapacityScheduler()
	service.StartAILogCleanupScheduler()
	handler.StartVideoTaskPoller()
	handler.StartCanvasImageWorker()
	service.WakeComfyBridgePoller()
	address := ":" + config.Cfg.Port
	if host := strings.TrimSpace(config.Cfg.BindHost); host != "" {
		address = net.JoinHostPort(host, config.Cfg.Port)
	}
	log.Fatal(router.New().Run(address))
}
