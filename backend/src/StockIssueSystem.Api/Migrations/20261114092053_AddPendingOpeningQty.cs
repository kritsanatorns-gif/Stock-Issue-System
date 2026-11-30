using Microsoft.EntityFrameworkCore.Migrations;
#nullable disable
namespace StockIssueSystem.Api.Migrations;
public partial class AddPendingOpeningQty : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder) => migrationBuilder.AddColumn<int>(
        name: "PendingOpeningQty", schema: "dbo", table: "Product", type: "int", nullable: false, defaultValue: 0);
    protected override void Down(MigrationBuilder migrationBuilder) => migrationBuilder.DropColumn(
        name: "PendingOpeningQty", schema: "dbo", table: "Product");
}
