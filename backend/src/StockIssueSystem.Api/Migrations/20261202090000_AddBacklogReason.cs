using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using StockIssueSystem.Api.Data;

#nullable disable

namespace StockIssueSystem.Api.Migrations;

[DbContext(typeof(AppDbContext))]
[Migration("20261202090000_AddBacklogReason")]
public partial class AddBacklogReason : Migration
{
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.Sql("""
            IF COL_LENGTH(N'dbo.StockHeader', N'BacklogReason') IS NULL
                ALTER TABLE dbo.StockHeader ADD BacklogReason nvarchar(500) NOT NULL
                    CONSTRAINT DF_StockHeader_BacklogReason DEFAULT N'';
            """);
    }

    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropColumn(name: "BacklogReason", schema: "dbo", table: "StockHeader");
    }
}
