package com.example.kursach.controller;

import com.example.kursach.entity.DocRoute;
import com.example.kursach.entity.Document;
import com.example.kursach.entity.Favorite;
import com.example.kursach.entity.User;
import com.example.kursach.repository.DocRouteRepository;
import com.example.kursach.repository.DocumentRepository;
import com.example.kursach.repository.FavoriteRepository;
import com.example.kursach.repository.UserRepository;
import com.example.kursach.util.JwtUtil;
import org.springframework.http.HttpHeaders;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/favorites")
@CrossOrigin(origins = "*")
public class FavoriteController {

    private final FavoriteRepository favoriteRepository;
    private final DocumentRepository documentRepository;
    private final DocRouteRepository docRouteRepository;
    private final UserRepository userRepository;

    public FavoriteController(FavoriteRepository favoriteRepository,
                              DocumentRepository documentRepository,
                              DocRouteRepository docRouteRepository,
                              UserRepository userRepository) {
        this.favoriteRepository = favoriteRepository;
        this.documentRepository = documentRepository;
        this.docRouteRepository = docRouteRepository;
        this.userRepository = userRepository;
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
    public ResponseEntity<?> getFavoriteDocuments(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        Long userId = extractUserId(auth);
        if (userId == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        List<Favorite> favorites = favoriteRepository.findByUserUserIdAndDocumentIsNotNull(userId);
        List<Map<String, Object>> result = new ArrayList<>();
        for (Favorite f : favorites) {
            Document d = f.getDocument();
            if (d == null) continue;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("favoriteId", f.getFavoriteId());
            m.put("documentId", d.getDocumentId());
            m.put("title", d.getTitle());
            m.put("content", d.getContent());
            m.put("status", d.getStatus());
            m.put("registrationNumber", d.getRegistrationNumber());
            m.put("registrationDate", d.getRegistrationDate());
            m.put("createdAt", d.getCreatedAt());
            m.put("updatedAt", d.getUpdatedAt());
            m.put("completedAt", d.getCompletedAt());
            m.put("deadline", d.getDeadline());
            if (d.getAuthor() != null) {
                User a = d.getAuthor();
                Map<String, Object> authorObj = new LinkedHashMap<>();
                authorObj.put("userId", a.getUserId());
                authorObj.put("tabNumber", a.getTabNumber());
                authorObj.put("lastName", a.getLastName());
                authorObj.put("firstName", a.getFirstName());
                authorObj.put("middleName", a.getMiddleName());
                m.put("author", authorObj);
                m.put("authorName", buildShortName(a));
                m.put("authorId", a.getUserId());
            } else {
                m.put("author", null);
                m.put("authorName", "—");
            }
            if (d.getCategory() != null) {
                m.put("categoryName", d.getCategory().getName());
                m.put("categoryCode", d.getCategory().getCode());
            }
            if (d.getDocumentType() != null) {
                m.put("typeName", d.getDocumentType().getName());
            }
            if (d.getDepartment() != null) {
                m.put("departmentName", d.getDepartment().getName());
            }
            result.add(m);
        }
        return ResponseEntity.ok(result);
    }

    @GetMapping("/tasks")
    @Transactional(readOnly = true)
    public ResponseEntity<?> getFavoriteTasks(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        Long userId = extractUserId(auth);
        if (userId == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        List<Favorite> favorites = favoriteRepository.findByUserUserIdAndRouteIsNotNull(userId);
        List<Map<String, Object>> result = new ArrayList<>();
        for (Favorite f : favorites) {
            DocRoute r = f.getRoute();
            if (r == null) continue;
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("favoriteId", f.getFavoriteId());
            m.put("routeId", r.getRouteId());
            if (r.getDocument() != null) {
                Document d = r.getDocument();
                m.put("documentId", d.getDocumentId());
                m.put("documentTitle", d.getTitle());
                m.put("title", d.getTitle());
                m.put("content", d.getContent());
                m.put("registrationNumber", d.getRegistrationNumber());
                m.put("documentStatus", d.getStatus());
                if (d.getAuthor() != null) {
                    User a = d.getAuthor();
                    Map<String, Object> authorObj = new LinkedHashMap<>();
                    authorObj.put("userId", a.getUserId());
                    authorObj.put("tabNumber", a.getTabNumber());
                    authorObj.put("lastName", a.getLastName());
                    authorObj.put("firstName", a.getFirstName());
                    authorObj.put("middleName", a.getMiddleName());
                    m.put("author", authorObj);
                    m.put("authorName", buildShortName(a));
                    m.put("authorId", a.getUserId());
                } else {
                    m.put("author", null);
                    m.put("authorName", "—");
                }
                if (d.getCategory() != null) {
                    m.put("categoryName", d.getCategory().getName());
                    m.put("categoryCode", d.getCategory().getCode());
                }
                if (d.getDocumentType() != null) {
                    m.put("typeName", d.getDocumentType().getName());
                }
            }
            m.put("status", r.getStatus());
            m.put("stepNumber", r.getStepNumber());
            m.put("deadline", r.getDeadline());
            m.put("actionName", r.getAction() != null ? r.getAction().getName() : null);
            m.put("actionCode", r.getAction() != null ? r.getAction().getCode() : null);
            result.add(m);
        }
        return ResponseEntity.ok(result);
    }

    @GetMapping("/document-ids")
    @Transactional(readOnly = true)
    public ResponseEntity<?> getFavoriteDocumentIds(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        Long userId = extractUserId(auth);
        if (userId == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        Set<Long> ids = favoriteRepository.findByUserUserIdAndDocumentIsNotNull(userId).stream()
                .filter(f -> f.getDocument() != null)
                .map(f -> f.getDocument().getDocumentId())
                .collect(Collectors.toSet());
        return ResponseEntity.ok(ids);
    }

    @GetMapping("/task-ids")
    @Transactional(readOnly = true)
    public ResponseEntity<?> getFavoriteTaskIds(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        Long userId = extractUserId(auth);
        if (userId == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        Set<Long> ids = favoriteRepository.findByUserUserIdAndRouteIsNotNull(userId).stream()
                .filter(f -> f.getRoute() != null)
                .map(f -> f.getRoute().getRouteId())
                .collect(Collectors.toSet());
        return ResponseEntity.ok(ids);
    }

    @PostMapping("/documents/toggle")
    @Transactional
    public ResponseEntity<?> toggleDocument(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth,
                                            @RequestBody Map<String, Object> body) {
        Long userId = extractUserId(auth);
        if (userId == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        Long docId = asLong(body.get("documentId"));
        if (docId == null) return ResponseEntity.badRequest().body(Map.of("error", "documentId обязателен"));

        User user = userRepository.findById(userId).orElseThrow();
        Document doc = documentRepository.findById(docId).orElse(null);
        if (doc == null) return ResponseEntity.status(404).body(Map.of("error", "Документ не найден"));

        Optional<Favorite> existing = favoriteRepository.findByUserUserIdAndDocumentDocumentId(userId, docId);
        if (existing.isPresent()) {
            favoriteRepository.delete(existing.get());
            return ResponseEntity.ok(Map.of("isFavorite", false));
        }
        Favorite f = new Favorite();
        f.setUser(user);
        f.setDocument(doc);
        f.setCreatedAt(LocalDateTime.now());
        favoriteRepository.save(f);
        return ResponseEntity.ok(Map.of("isFavorite", true));
    }

    @PostMapping("/tasks/toggle")
    @Transactional
    public ResponseEntity<?> toggleTask(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth,
                                        @RequestBody Map<String, Object> body) {
        Long userId = extractUserId(auth);
        if (userId == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        Long routeId = asLong(body.get("routeId"));
        if (routeId == null) return ResponseEntity.badRequest().body(Map.of("error", "routeId обязателен"));

        User user = userRepository.findById(userId).orElseThrow();
        DocRoute route = docRouteRepository.findById(routeId).orElse(null);
        if (route == null) return ResponseEntity.status(404).body(Map.of("error", "Задача не найдена"));

        Optional<Favorite> existing = favoriteRepository.findByUserUserIdAndRouteRouteId(userId, routeId);
        if (existing.isPresent()) {
            favoriteRepository.delete(existing.get());
            return ResponseEntity.ok(Map.of("isFavorite", false));
        }
        Favorite f = new Favorite();
        f.setUser(user);
        f.setRoute(route);
        f.setCreatedAt(LocalDateTime.now());
        favoriteRepository.save(f);
        return ResponseEntity.ok(Map.of("isFavorite", true));
    }

    private static Long asLong(Object o) {
        if (o == null) return null;
        if (o instanceof Number n) return n.longValue();
        String s = o.toString().trim();
        if (s.isEmpty() || "null".equals(s)) return null;
        try {
            return Long.parseLong(s);
        } catch (NumberFormatException e) {
            return null;
        }
    }

    private String buildShortName(User u) {
        if (u == null) return "—";
        String ln = u.getLastName() == null ? "" : u.getLastName();
        String fn = u.getFirstName() == null ? "" : u.getFirstName();
        String mn = u.getMiddleName() == null ? "" : u.getMiddleName();
        StringBuilder sb = new StringBuilder(ln);
        if (!fn.isEmpty()) sb.append(' ').append(fn.charAt(0)).append('.');
        if (!mn.isEmpty()) sb.append(' ').append(mn.charAt(0)).append('.');
        return sb.toString().trim();
    }
}