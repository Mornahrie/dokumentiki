package com.example.kursach.repository;

import com.example.kursach.entity.Notification;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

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

    void deleteByRouteRouteId(Long routeId);

    void deleteByDocumentDocumentId(Long documentId);
}