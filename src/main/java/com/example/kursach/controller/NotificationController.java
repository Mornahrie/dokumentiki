package com.example.kursach.controller;

import com.example.kursach.entity.DocRoute;
import com.example.kursach.entity.Notification;
import com.example.kursach.entity.User;
import com.example.kursach.repository.DocRouteRepository;
import com.example.kursach.repository.NotificationRepository;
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
@RequestMapping("/api/notifications")
@CrossOrigin(origins = "*")
public class NotificationController {

    private final NotificationRepository notificationRepository;
    private final DocRouteRepository docRouteRepository;
    private final UserRepository userRepository;

    public NotificationController(NotificationRepository notificationRepository,
                                  DocRouteRepository docRouteRepository,
                                  UserRepository userRepository) {
        this.notificationRepository = notificationRepository;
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

    @GetMapping
    @Transactional
    public ResponseEntity<?> getAll(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        Long userId = extractUserId(auth);
        if (userId == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));

        ensureTaskNotifications(userId);

        List<Map<String, Object>> result = notificationRepository
                .findByUserUserIdOrderByCreatedAtDesc(userId).stream()
                .map(n -> {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("notificationId", n.getNotificationId());
                    m.put("type", n.getType());
                    m.put("title", n.getTitle());
                    m.put("message", n.getMessage());
                    m.put("isRead", n.getIsRead());
                    m.put("createdAt", n.getCreatedAt());
                    m.put("readAt", n.getReadAt());
                    if (n.getRoute() != null) {
                        m.put("routeId", n.getRoute().getRouteId());
                        if (n.getRoute().getDocument() != null) {
                            m.put("documentId", n.getRoute().getDocument().getDocumentId());
                            m.put("documentTitle", n.getRoute().getDocument().getTitle());
                        }
                    }
                    if (n.getDocument() != null) {
                        m.put("documentId", n.getDocument().getDocumentId());
                        m.put("documentTitle", n.getDocument().getTitle());
                    }
                    return m;
                }).collect(Collectors.toList());

        return ResponseEntity.ok(result);
    }

    @GetMapping("/count-unread")
    @Transactional
    public ResponseEntity<?> countUnread(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        Long userId = extractUserId(auth);
        if (userId == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        ensureTaskNotifications(userId);
        long count = notificationRepository.countByUserUserIdAndIsReadFalse(userId);
        return ResponseEntity.ok(Map.of("count", count));
    }

    @GetMapping("/count-unread-tasks")
    @Transactional
    public ResponseEntity<?> countUnreadTasks(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        Long userId = extractUserId(auth);
        if (userId == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        ensureTaskNotifications(userId);
        long count = notificationRepository.countUnreadActiveTasks(userId);
        return ResponseEntity.ok(Map.of("count", count));
    }

    @PostMapping("/{id}/read")
    @Transactional
    public ResponseEntity<?> markRead(@PathVariable Long id,
                                      @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        Long userId = extractUserId(auth);
        if (userId == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        Notification n = notificationRepository.findById(id).orElse(null);
        if (n == null || !n.getUser().getUserId().equals(userId)) {
            return ResponseEntity.status(404).body(Map.of("error", "Уведомление не найдено"));
        }
        if (!Boolean.TRUE.equals(n.getIsRead())) {
            n.setIsRead(true);
            n.setReadAt(LocalDateTime.now());
            notificationRepository.save(n);
        }
        return ResponseEntity.ok(Map.of("message", "Отмечено прочитанным"));
    }

    @PostMapping("/read-all")
    @Transactional
    public ResponseEntity<?> markAllRead(@RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        Long userId = extractUserId(auth);
        if (userId == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        ensureTaskNotifications(userId);
        List<Notification> unread = notificationRepository.findByUserUserIdAndIsReadFalse(userId);
        LocalDateTime now = LocalDateTime.now();
        for (Notification n : unread) {
            n.setIsRead(true);
            n.setReadAt(now);
        }
        notificationRepository.saveAll(unread);
        return ResponseEntity.ok(Map.of("message", "Все уведомления прочитаны", "count", unread.size()));
    }

    @PostMapping("/route/{routeId}/read")
    @Transactional
    public ResponseEntity<?> markReadByRoute(@PathVariable Long routeId,
                                             @RequestHeader(value = HttpHeaders.AUTHORIZATION, required = false) String auth) {
        Long userId = extractUserId(auth);
        if (userId == null) return ResponseEntity.status(401).body(Map.of("error", "Unauthorized"));
        Optional<Notification> opt = notificationRepository.findByUserUserIdAndRouteRouteId(userId, routeId);
        if (opt.isEmpty()) return ResponseEntity.ok(Map.of("message", "Уведомление не найдено"));
        Notification n = opt.get();
        if (!Boolean.TRUE.equals(n.getIsRead())) {
            n.setIsRead(true);
            n.setReadAt(LocalDateTime.now());
            notificationRepository.save(n);
        }
        return ResponseEntity.ok(Map.of("message", "Отмечено прочитанным"));
    }

    private void ensureTaskNotifications(Long userId) {
        User user = userRepository.findById(userId).orElse(null);
        if (user == null) return;

        Set<Long> existingRouteIds = notificationRepository.findByUserUserId(userId).stream()
                .filter(n -> n.getRoute() != null)
                .map(n -> n.getRoute().getRouteId())
                .collect(Collectors.toSet());

        List<DocRoute> routes = docRouteRepository.findByAssignedUserUserId(userId);
        List<Notification> toSave = new ArrayList<>();
        for (DocRoute route : routes) {
            String status = route.getStatus();
            if (!"PENDING".equals(status) && !"IN_PROGRESS".equals(status)) continue;
            if (existingRouteIds.contains(route.getRouteId())) continue;

            Notification n = new Notification();
            n.setUser(route.getAssignedUser());
            n.setRoute(route);
            n.setType("TASK");
            String actionName = route.getAction() != null && route.getAction().getName() != null
                    ? route.getAction().getName() : "Задача";
            String docTitle = route.getDocument() != null && route.getDocument().getTitle() != null
                    ? route.getDocument().getTitle() : "документ";
            n.setTitle("Новая задача: " + actionName);
            n.setMessage("Документ: " + docTitle);
            n.setIsRead(false);
            n.setCreatedAt(route.getCreatedAt() != null ? route.getCreatedAt() : LocalDateTime.now());
            toSave.add(n);
        }
        if (!toSave.isEmpty()) notificationRepository.saveAll(toSave);
    }
}