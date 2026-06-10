using System.Windows;
using System.IO;
using GrossingDesktop.Client.Services;

namespace GrossingDesktop.Client;

public partial class App : Application
{
	private static readonly string CrashLogPath = Path.Combine(
		Path.GetTempPath(),
		"PenguinScribe",
		"logs",
		"desktop-crash.log"
	);

	protected override void OnExit(ExitEventArgs e)
	{
		base.OnExit(e);
	}

	protected override void OnStartup(StartupEventArgs e)
	{
		RegisterGlobalExceptionHandlers();

		base.OnStartup(e);

		if (RuntimeProtectionService.IsEnvironmentSafe())
		{
			return;
		}

		MessageBox.Show(
			"Security policy violation detected. Debugging and interception tools are blocked.",
			"Startup Blocked",
			MessageBoxButton.OK,
			MessageBoxImage.Error
		);

		Shutdown();
	}

	private void RegisterGlobalExceptionHandlers()
	{
		DispatcherUnhandledException += (_, args) =>
		{
			LogUnhandled("DispatcherUnhandledException", args.Exception);
			args.Handled = true;
		};

		AppDomain.CurrentDomain.UnhandledException += (_, args) =>
		{
			LogUnhandled("AppDomainUnhandledException", args.ExceptionObject as Exception);
		};

		TaskScheduler.UnobservedTaskException += (_, args) =>
		{
			LogUnhandled("TaskSchedulerUnobservedTaskException", args.Exception);
			args.SetObserved();
		};
	}

	private static void LogUnhandled(string stage, Exception? exception)
	{
		try
		{
			var directory = Path.GetDirectoryName(CrashLogPath);
			if (!string.IsNullOrWhiteSpace(directory))
			{
				Directory.CreateDirectory(directory);
			}

			var message = exception?.Message ?? "Unknown exception";
			var type = exception?.GetType().FullName ?? "UnknownType";
			var stack = exception?.StackTrace ?? string.Empty;
			File.AppendAllLines(
				CrashLogPath,
				new[] { $"{DateTime.UtcNow:O} | stage={stage} | type={type} | message={message} | stack={stack}" }
			);
		}
		catch
		{
			// Logging must never throw from global exception handlers.
		}
	}
}
