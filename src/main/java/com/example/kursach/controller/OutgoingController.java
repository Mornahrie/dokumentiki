package com.example.kursach.controller;

import com.example.kursach.entity.DocRoute;
import com.example.kursach.entity.Document;
import com.example.kursach.repository.DocRouteRepository;
import com.example.kursach.repository.DocumentRepository;
import com.example.kursach.util.JwtUtil;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.util.*;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/outgoing")
@CrossOrigin(origins = "*")
public class OutgoingController {

    private final DocumentRepository documentRepository;
    private final DocRouteRepository docRouteRepository;

    public OutgoingController(DocumentRepository documentRepository, DocRouteRepository docRouteRepository) {
        this.documentRepository = documentRepository;
        this.docRouteRepository = docRouteRepository;
    }

    private Long extractUserId(String authHeader) {
        if (authHeader == null || !authHeader.startsWith("Bearer ")) return null;
        try {
            return JwtUtil.extractUserId(authHeader.substring(7));
        } catch (Exception e) {
            return null;
        }
    }

    @GetMapping("/documents")
    @Transactional(readOnly = true)
    public ResponseEntity<?> getOutgoingDocuments(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        Long userId = extractUserId(auth);
        if (userId == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        List<Document> docs = new ArrayList<>(documentRepository.findByAuthorUserId(userId));
        docs.sort((a, b) -> {
            if (a.getCreatedAt() == null && b.getCreatedAt() == null) return 0;
            if (a.getCreatedAt() == null) return 1;
            if (b.getCreatedAt() == null) return -1;
            return b.getCreatedAt().compareTo(a.getCreatedAt());
        });
        return ResponseEntity.ok(docs);
    }

    @GetMapping("/tasks")
    @Transactional(readOnly = true)
    public ResponseEntity<?> getOutgoingTasks(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        Long userId = extractUserId(auth);
        if (userId == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));

        List<Document> myDocs = documentRepository.findByAuthorUserId(userId);
        if (myDocs.isEmpty()) return ResponseEntity.ok(Collections.emptyList());
        List<Long> docIds = myDocs.stream().map(Document::getDocumentId).collect(Collectors.toList());
        List<DocRoute> routes = docRouteRepository.findByDocumentDocumentIdIn(docIds);

        List<Map<String, Object>> result = new ArrayList<>();
        for (DocRoute r : routes) {
            if (r.getAssignedUser() != null && r.getAssignedUser().getUserId().equals(userId)) continue;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("routeId", r.getRouteId());
            m.put("documentId", r.getDocument() != null ? r.getDocument().getDocumentId() : null);
            m.put("documentTitle", r.getDocument() != null ? r.getDocument().getTitle() : null);
            m.put("registrationNumber", r.getDocument() != null ? r.getDocument().getRegistrationNumber() : null);
            m.put("status", r.getStatus());
            m.put("stepNumber", r.getStepNumber());
            m.put("deadline", r.getDeadline());
            m.put("createdAt", r.getCreatedAt());
            m.put("completedAt", r.getCompletedAt());
            m.put("actionName", r.getAction() != null ? r.getAction().getName() : null);
            if (r.getAssignedUser() != null) {
                Map<String, Object> u = new LinkedHashMap<>();
                u.put("userId", r.getAssignedUser().getUserId());
                u.put("firstName", r.getAssignedUser().getFirstName());
                u.put("lastName", r.getAssignedUser().getLastName());
                u.put("middleName", r.getAssignedUser().getMiddleName());
                m.put("assignedUser", u);
            }
            result.add(m);
        }
        result.sort((a, b) -> {
            Object ca = a.get("createdAt");
            Object cb = b.get("createdAt");
            if (ca == null && cb == null) return 0;
            if (ca == null) return 1;
            if (cb == null) return -1;
            return cb.toString().compareTo(ca.toString());
        });
        return ResponseEntity.ok(result);
    }
}