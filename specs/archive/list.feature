Feature: List archived recordings
  To review what an indexed archive holds
  Drone Path lists indexed recordings, optionally filtered or grouped into flights.

  Scenario: Listing an archive prints every indexed recording with its availability
    Given an archive containing these indexed recordings:
      | recording          | route            | availability |
      | harbor-morning.mp4 | Harbor Promenade |              |
      | alpine-ridge.mp4   | Alpine Ridge     | offline      |
    When I run the archive command "list"
    Then standard output is:
      """
      [offline] alpine-ridge.mp4
      [online] harbor-morning.mp4
      """

  Scenario: Listing only offline recordings
    Given an archive containing these indexed recordings:
      | recording          | route            | availability |
      | harbor-morning.mp4 | Harbor Promenade |              |
      | alpine-ridge.mp4   | Alpine Ridge     | offline      |
    When I run the archive command "list --status offline --json"
    Then the listed recordings are:
      | recording        |
      | alpine-ridge.mp4 |

  Scenario: Consecutive clips of one flight are grouped together
    Given an archive containing these indexed recordings:
      | recording    | route            | camera time          |
      | DJI_0001.mp4 | Harbor Promenade | 2026-06-15T10:00:00Z |
      | DJI_0002.mp4 | Harbor Return    | 2026-06-15T10:00:05Z |
      | DJI_0003.mp4 | Alpine Ridge     | 2026-06-15T11:00:00Z |
    When I run the archive command "list --group-by flight --json"
    Then the listed flights are:
      | flight | recording    |
      | 1      | DJI_0001.mp4 |
      | 1      | DJI_0002.mp4 |
      | 2      | DJI_0003.mp4 |

  Scenario: A recording split at the camera's file size limit is listed as a split continuation
    Given an archive containing these indexed recordings:
      | recording    | route            | camera time          | file size  |
      | DJI_0001.mp4 | Harbor Promenade | 2026-06-15T10:00:00Z | 4000000000 |
      | DJI_0002.mp4 | Harbor Return    | 2026-06-15T10:00:03Z |            |
    When I run the archive command "list --group-by flight --json"
    Then the listed flights are:
      | flight | recording    | split from   |
      | 1      | DJI_0001.mp4 |              |
      | 1      | DJI_0002.mp4 | DJI_0001.mp4 |

  Scenario: Listing shot segments of a given type
    Given an archive containing these indexed recordings:
      | recording          | route            |
      | harbor-morning.mp4 | Harbor Promenade |
    When I run the archive command "list --segment-type smooth-glide --json"
    Then the listed shot segments are:
      | recording          | type         |
      | harbor-morning.mp4 | smooth-glide |
