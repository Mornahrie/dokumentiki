package com.example.kursach.repository;

import com.example.kursach.entity.Notification;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

@Repository
public interface NotificationRepository extends JpaRepository<Notification, Long> {

    List<Notification> findByUserUserId(Long userId);

    List<Notification> findByUserUserIdOrderByCreatedAtDesc(Long userId);

    List<Notification> findByUserUserIdAndIsReadFalse(Long userId);

    Optional<Notification> findByUserUserIdAndRouteRouteId(Long userId, Long routeId);

    boolean existsByUserUserIdAndRouteRouteId(Long userId, Long routeId);

    long countByUserUserIdAndIsReadFalse(Long userId);

    @Query("SELECT COUNT(n) FROM Notification n " +
            "WHERE n.user.userId = :userId " +
            "AND n.type = 'TASK' " +
            "AND n.route IS NOT NULL " +
            "AND n.route.startedAt IS NULL " +
            "AND n.route.completedAt IS NULL")
    long countUnreadActiveTasks(@Param("userId") Long userId);


    @Modifying(flushAutomatically = true)
    @Query(value = "INSERT INTO notifications (user_id, route_id, type, title, message, is_read, created_at) " +
            "VALUES (:userId, :routeId, 'TASK', :title, :message, false, :createdAt) " +
            "ON CONFLICT (user_id, route_id) DO NOTHING",
            nativeQuery = true)
    void insertTaskNotificationIfAbsent(@Param("userId") Long userId,
                                        @Param("routeId") Long routeId,
                                        @Param("title") String title,
                                        @Param("message") String message,
                                        @Param("createdAt") LocalDateTime createdAt);

    void deleteByRouteRouteId(Long routeId);

    void deleteByDocumentDocumentId(Long documentId);
}