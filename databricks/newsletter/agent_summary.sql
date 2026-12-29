WITH sends AS (
  SELECT person_id, id AS send_id, document_id, ordered_at, from_unixtime(ordered_at / 1000) AS sent_at
  FROM main.silver_marketing_orders.order_history
  WHERE fulfillment_type = 'SEND_MC_EMAIL'
    AND LOWER(title) LIKE '%monthly newsletter email nw%'
    AND COALESCE(_is_deleted, FALSE) = FALSE
    AND deleted_at IS NULL
),
deliverables AS (
  SELECT deliverable_id, user_id,
    MIN(CASE WHEN event_type = 4 THEN `timestamp` END) AS first_delivered_ms,
    COUNT(DISTINCT CASE WHEN event_type = 4 THEN recipient END) AS delivered,
    COUNT(DISTINCT CASE WHEN event_type = 6 THEN recipient END) AS opened,
    COUNT(DISTINCT CASE WHEN event_type = 7 THEN recipient END) AS clicked
  FROM main.silver_notification.email_tracking
  WHERE deliverable_type_str = 'MARKETING_CAMPAIGNS'
    AND _partition_key >= '2022-01-01'
    AND user_id IN (SELECT DISTINCT person_id FROM sends)
  GROUP BY ALL
),
matched AS (
  SELECT s.send_id, d.delivered, d.opened, d.clicked,
    ROW_NUMBER() OVER (PARTITION BY d.deliverable_id ORDER BY d.first_delivered_ms - s.ordered_at) AS rn
  FROM sends s
  JOIN deliverables d
    ON d.user_id = s.person_id
   AND d.first_delivered_ms BETWEEN s.ordered_at AND s.ordered_at + 300000
),
send_stats AS (
  SELECT send_id, SUM(delivered) AS delivered, SUM(opened) AS opened, SUM(clicked) AS clicked
  FROM matched WHERE rn = 1 GROUP BY send_id
),
agents AS (
  SELECT agent_people_service_id, MAX(agent_full_name) AS agent_full_name, MAX(agent_compass_email) AS agent_email
  FROM main.platinum_polaris.vw_dim_agent
  GROUP BY agent_people_service_id
),
summary AS (
  SELECT
    s.person_id AS agent_id,
    COUNT(DISTINCT s.send_id) AS total_email_blasts_sent,
    COUNT(DISTINCT DATE_TRUNC('MONTH', s.sent_at)) AS active_months,
    COUNT(DISTINCT s.document_id) AS num_distinct_newsletters,
    COUNT(DISTINCT ss.send_id) AS num_sends_with_tracking,
    SUM(ss.delivered) AS emails_delivered,
    SUM(ss.opened) AS unique_opens,
    SUM(ss.clicked) AS unique_clicks,
    MIN(s.sent_at) AS first_sent_at,
    MAX(s.sent_at) AS last_sent_at
  FROM sends s
  LEFT JOIN send_stats ss ON s.send_id = ss.send_id
  GROUP BY s.person_id
)
SELECT
  sm.agent_id,
  COALESCE(a.agent_full_name, CONCAT('Unknown (', sm.agent_id, ')')) AS agent_full_name,
  a.agent_email,
  sm.total_email_blasts_sent,
  sm.active_months,
  ROUND(sm.total_email_blasts_sent / sm.active_months, 2) AS avg_blasts_per_active_month,
  sm.num_distinct_newsletters,
  sm.num_sends_with_tracking,
  sm.emails_delivered,
  ROUND(sm.emails_delivered / NULLIF(sm.num_sends_with_tracking, 0), 0) AS avg_recipients_per_send,
  sm.unique_opens,
  sm.unique_opens / NULLIF(sm.emails_delivered, 0) AS open_rate,
  sm.unique_clicks,
  sm.unique_clicks / NULLIF(sm.emails_delivered, 0) AS click_rate,
  sm.unique_clicks / NULLIF(sm.unique_opens, 0) AS click_to_open_rate,
  sm.first_sent_at,
  sm.last_sent_at
FROM summary sm
LEFT JOIN agents a ON sm.agent_id = a.agent_people_service_id
