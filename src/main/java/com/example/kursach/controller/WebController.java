package com.example.kursach.controller;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

@Controller
public class WebController {

    @GetMapping("/login")
    public String loginPage() {
        return "login";
    }

    @GetMapping({"/", "/main"})
    public String mainPage() {
        return "main";
    }

    @GetMapping("/documents/create")
    public String createDocumentPage() {
        return "create-document";
    }

    @GetMapping("/outgoing")
    public String outgoingPage() {
        return "outgoing";
    }

    @GetMapping("/favorites")
    public String favoritesPage() {
        return "favorites";
    }

    @GetMapping("/notifications")
    public String notificationsPage() {
        return "notifications";
    }
}