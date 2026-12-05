Feature: Choose the interface language

  Scenario: A chosen language applies right away and survives a relaunch
    Given Drone Path Desktop has no watched folders configured
    And I launch Drone Path Desktop
    When I open Settings and choose "Deutsch" as the language
    Then the menu bar shows "Datei" and "Ansicht"
    When I relaunch Drone Path Desktop
    Then the menu bar shows "Datei" and "Ansicht"
    And Settings shows "Deutsch" as the language

  Scenario: Choosing the system default returns to the system language
    Given Drone Path Desktop has no watched folders configured
    And my system language is English
    And the interface language is set to "Deutsch"
    And I launch Drone Path Desktop
    When I open Settings and choose "Systemsprache" as the language
    Then the menu bar shows "File" and "View"
    When I relaunch Drone Path Desktop
    Then the menu bar shows "File" and "View"
    And Settings shows "System default" as the language

  Scenario: A language that cannot be saved leaves the interface unchanged
    Given Drone Path Desktop has no watched folders configured
    And I launch Drone Path Desktop
    And Drone Path Desktop can no longer save its settings
    When I open Settings and choose "Deutsch" as the language
    Then the "Settings" dialog shows "The language setting could not be saved. Try again."
    And the menu bar shows "File" and "View"
    And Settings shows "English" as the language
